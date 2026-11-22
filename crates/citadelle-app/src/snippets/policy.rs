//! The resource policy of the first delivery (`docs/spec/user-css.md`):
//! imports and every resource-loading construct are ignored before a snippet
//! reaches the window, while the rest of its CSS applies as written.
//!
//! The CSS goes through `cssparser`'s tokenizer, item by item: a statement
//! or declaration that holds an `@import` (wherever it sits in the item) or
//! names a resource (`url()`, `src()`,
//! `image-set()`, ...) is left out, anywhere it nests. Escapes are decoded
//! before the check, and custom properties are checked like any other
//! declaration, so `var()` can't bring a resource back in. Everything else
//! is copied byte for byte, so syntax mistakes stay for the WebView to
//! recover from as it always does. The ignored constructs come back with
//! their positions, for diagnostics.

use cssparser::{ParseError, Parser, SourceLocation, Token};

/// The functions that load a resource, beside `url()` itself.
const LOADING_FUNCTIONS: [&str; 8] = [
    "url",
    "src",
    "image",
    "-webkit-image",
    "image-set",
    "-webkit-image-set",
    "cross-fade",
    "-webkit-cross-fade",
];

/// A snippet's CSS after the policy.
#[derive(Debug, Clone, PartialEq, Eq)]
pub struct Filtered {
    /// The CSS without the ignored statements and declarations.
    pub css: String,
    pub ignored: Vec<Ignored>,
}

/// A statement or declaration the policy left out.
#[derive(Debug, Clone, PartialEq, Eq)]
pub struct Ignored {
    /// 1-based, where the statement or declaration starts.
    pub line: u32,
    /// 1-based.
    pub column: u32,
    /// What made it ignored: `@import`, `url()`, `image-set()`, ...
    pub construct: String,
}

/// Applies the policy to `css`.
pub fn filter_resources(css: &str) -> Filtered {
    let mut parser = Parser::new(css);
    let mut filtered = Filtered {
        css: String::with_capacity(css.len()),
        ignored: Vec::new(),
    };
    filter_items(&mut parser, &mut filtered);
    filtered
}

/// How an item of a rule list or declaration block ends.
enum End {
    Semicolon,
    /// A `{}` block follows the prelude, which ends at this position.
    Block(cssparser::SourcePosition),
    Eof,
}

/// Copies the items of a rule list or a declaration block (they mix with
/// nesting) to `out`, leaving out the ones that load resources.
fn filter_items(input: &mut Parser, out: &mut Filtered) {
    loop {
        let start = input.position();
        let mut first: Option<SourceLocation> = None;
        let mut found: Option<String> = None;
        let end = loop {
            let before = input.position();
            let location = input.current_source_location();
            let Ok(token) = input.next_including_whitespace_and_comments() else {
                break End::Eof;
            };
            let token = token.clone();
            // Browsers skip CDO and CDC at the top of a stylesheet, so they
            // can't hide the statement that follows.
            let skipped = matches!(
                token,
                Token::WhiteSpace(_) | Token::Comment(_) | Token::CDO | Token::CDC
            );
            if first.is_none() && !skipped {
                first = Some(location);
            }
            // Anywhere in the item, not only first: whatever a browser makes
            // of what precedes it, an import never reaches the window.
            if found.is_none()
                && matches!(&token, Token::AtKeyword(name) if name.eq_ignore_ascii_case("import"))
            {
                found = Some("@import".to_owned());
            }
            match token {
                Token::Semicolon => break End::Semicolon,
                Token::CurlyBracketBlock => break End::Block(before),
                token if found.is_none() => found = loading(&token, input),
                _ => {}
            }
        };
        let ignore = |out: &mut Filtered, construct: String| {
            let location = first.unwrap_or(SourceLocation { line: 0, column: 1 });
            out.ignored.push(Ignored {
                line: location.line + 1,
                column: location.column,
                construct,
            });
        };
        match (end, found) {
            (End::Block(_), Some(construct)) => ignore(out, construct),
            (End::Block(prelude_end), None) => {
                out.css.push_str(input.slice(start..prelude_end));
                out.css.push('{');
                let _ = input.parse_nested_block(|block| {
                    filter_items(block, out);
                    Ok::<_, ParseError<()>>(())
                });
                out.css.push('}');
            }
            (End::Semicolon, Some(construct)) => ignore(out, construct),
            (End::Eof, Some(construct)) => {
                ignore(out, construct);
                return;
            }
            (End::Semicolon, None) => out.css.push_str(input.slice_from(start)),
            (End::Eof, None) => {
                out.css.push_str(input.slice_from(start));
                return;
            }
        }
    }
}

/// The resource-loading construct `token` is or holds, looking inside its
/// block when it opens one.
fn loading(token: &Token, input: &mut Parser) -> Option<String> {
    match token {
        Token::UnquotedUrl(_) | Token::BadUrl(_) => return Some("url()".to_owned()),
        Token::Function(name) => {
            if let Some(function) = LOADING_FUNCTIONS
                .iter()
                .find(|function| name.eq_ignore_ascii_case(function))
            {
                return Some(format!("{function}()"));
            }
        }
        Token::ParenthesisBlock | Token::SquareBracketBlock | Token::CurlyBracketBlock => {}
        _ => return None,
    }
    input
        .parse_nested_block(|block| {
            let mut found = None;
            while let Ok(token) = block.next_including_whitespace_and_comments() {
                let token = token.clone();
                found = found.or_else(|| loading(&token, block));
            }
            Ok::<_, ParseError<()>>(found)
        })
        .ok()
        .flatten()
}
