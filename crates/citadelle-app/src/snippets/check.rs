//! Check enabled snippets (`docs/spec/user-css.md`): reads every enabled
//! snippet afresh and reports, per file, what can't be read, the syntax
//! problems `cssparser` finds and the constructs the resource policy
//! ignores. Informative only: nothing here changes the activation choices,
//! the order or the CSS the window applies, which keeps applying the usable
//! CSS of a file with mistakes, as browsers do.

use cssparser::{
    AtRuleParser, CowRcStr, DeclarationParser, ParseError, Parser, ParserState,
    QualifiedRuleParser, RuleBodyItemParser, RuleBodyParser, SourceLocation, StyleSheetParser,
};
use serde::Serialize;

use super::{Snippets, discover, policy, read};

/// The diagnostics of one enabled snippet.
#[derive(Debug, Clone, PartialEq, Eq, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct SnippetCheck {
    /// The filename, the snippet's identity.
    pub name: String,
    /// The full path, to find the file in an editor.
    pub file: String,
    /// In file order; empty when the check found nothing.
    pub diagnostics: Vec<Diagnostic>,
}

/// A problem the check found in a snippet.
#[derive(Debug, Clone, PartialEq, Eq, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct Diagnostic {
    pub kind: DiagnosticKind,
    /// 1-based; `None` when the problem is the whole file.
    pub line: Option<u32>,
    /// 1-based.
    pub column: Option<u32>,
    pub message: String,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize)]
#[serde(rename_all = "camelCase")]
pub enum DiagnosticKind {
    /// The file can't be read: nothing new of it applies.
    Read,
    /// CSS the WebView skips, while the rest of the file applies.
    Syntax,
    /// An import or resource-loading construct the resource policy left out.
    Ignored,
}

impl Snippets {
    /// Checks the enabled snippets as saved on disk now, in effective order,
    /// one entry per file. An enabled snippet that is gone is reported as
    /// unreadable.
    pub fn check(&self) -> Vec<SnippetCheck> {
        let inner = self.inner.lock().unwrap();
        let folder = inner.folder.clone();
        let mut names = inner.names.clone();
        for name in discover(&folder) {
            if !names.contains(&name) {
                names.push(name);
            }
        }
        names.retain(|name| inner.prefs.enabled.contains(name));
        drop(inner);
        names
            .into_iter()
            .map(|name| {
                let path = folder.join(&name);
                let diagnostics = match read(&path) {
                    Ok(Some(bytes)) => diagnose(&String::from_utf8_lossy(&bytes)),
                    Ok(None) => vec![whole_file(format!(
                        "Could not read {name}: the file is missing"
                    ))],
                    Err(error) => vec![whole_file(format!("Could not read {name}: {error}"))],
                };
                SnippetCheck {
                    name,
                    file: path.display().to_string(),
                    diagnostics,
                }
            })
            .collect()
    }
}

fn whole_file(message: String) -> Diagnostic {
    Diagnostic {
        kind: DiagnosticKind::Read,
        line: None,
        column: None,
        message,
    }
}

/// The syntax problems and ignored constructs of `css`, in file order.
fn diagnose(css: &str) -> Vec<Diagnostic> {
    let mut diagnostics = syntax_problems(css);
    diagnostics.extend(
        policy::filter_resources(css)
            .ignored
            .into_iter()
            .map(|ignored| Diagnostic {
                kind: DiagnosticKind::Ignored,
                line: Some(ignored.line),
                column: Some(ignored.column),
                message: format!(
                    "{} ignored: snippets can't load imports or other resources",
                    ignored.construct
                ),
            }),
    );
    diagnostics.sort_by_key(|diagnostic| (diagnostic.line, diagnostic.column));
    diagnostics
}

/// What `cssparser`, parsing `css` as a stylesheet with nesting, rejects:
/// the rules and declarations it would skip, and a block left open at the
/// end of the file. It knows CSS syntax, not properties or selectors.
fn syntax_problems(css: &str) -> Vec<Diagnostic> {
    let mut input = Parser::new(css);
    let mut checker = Checker {
        len: css.len(),
        problems: Vec::new(),
        unclosed: false,
    };
    let errors: Vec<_> = StyleSheetParser::new(&mut input, &mut checker)
        .filter_map(Result::err)
        .collect();
    for (error, slice, location) in errors {
        checker.skipped(&error, slice, location);
    }
    checker.problems
}

struct Checker {
    /// The length of the CSS, to spot a block the end of the file closes.
    len: usize,
    problems: Vec<Diagnostic>,
    /// A block left open is reported once, for the innermost one.
    unclosed: bool,
}

type Error = ParseError<()>;

impl Checker {
    fn problem(&mut self, location: SourceLocation, message: String) {
        self.problems.push(Diagnostic {
            kind: DiagnosticKind::Syntax,
            line: Some(location.line + 1),
            column: Some(location.column),
            message,
        });
    }

    /// A rule or declaration the parser skips, `slice` being its text.
    fn skipped(&mut self, error: &Error, slice: &str, location: SourceLocation) {
        let text: String = slice.split_whitespace().collect::<Vec<_>>().join(" ");
        let mut shown: String = text.chars().take(60).collect();
        if shown.len() < text.len() {
            shown.push('…');
        }
        let message = match error.kind {
            cssparser::ParseErrorKind::Basic(cssparser::BasicParseErrorKind::EndOfInput) => {
                format!("Unexpected end of file in \"{shown}\"")
            }
            _ => format!("Invalid CSS skipped: \"{shown}\""),
        };
        self.problem(location, message);
    }

    /// Parses a `{}` block's contents, reporting what it skips and whether
    /// the end of the file closes it.
    fn body(&mut self, start: &ParserState, input: &mut Parser) {
        let errors: Vec<_> = RuleBodyParser::new(input, self)
            .filter_map(Result::err)
            .collect();
        for (error, slice, location) in errors {
            self.skipped(&error, slice, location);
        }
        if input.position().byte_index() == self.len && !self.unclosed {
            self.unclosed = true;
            self.problem(
                start.source_location(),
                "This rule's block is never closed: a \"}\" is missing".to_owned(),
            );
        }
    }
}

/// Accepts the tokens up to the parser's limit when none is a parse error
/// (a bad string or url, or a stray closing bracket).
fn well_formed(input: &mut Parser) -> Result<(), Error> {
    input.expect_no_error_token().map_err(Into::into)
}

impl<'i> QualifiedRuleParser<'i> for Checker {
    type Prelude = ();
    type QualifiedRule = ();
    type Error = ();

    fn parse_prelude(&mut self, input: &mut Parser<'i>) -> Result<(), Error> {
        if input.is_exhausted() {
            return Err(input.new_error_for_next_token());
        }
        well_formed(input)
    }

    fn parse_block(
        &mut self,
        _: (),
        start: &ParserState,
        input: &mut Parser<'i>,
    ) -> Result<(), Error> {
        self.body(start, input);
        Ok(())
    }
}

impl<'i> AtRuleParser<'i> for Checker {
    type Prelude = ();
    type AtRule = ();
    type Error = ();

    fn parse_prelude(&mut self, _: CowRcStr<'i>, input: &mut Parser<'i>) -> Result<(), Error> {
        well_formed(input)
    }

    fn rule_without_block(&mut self, _: (), _: &ParserState) -> Result<(), ()> {
        Ok(())
    }

    fn parse_block(
        &mut self,
        _: (),
        start: &ParserState,
        input: &mut Parser<'i>,
    ) -> Result<(), Error> {
        self.body(start, input);
        Ok(())
    }
}

impl<'i> DeclarationParser<'i> for Checker {
    type Declaration = ();
    type Error = ();

    fn parse_value(
        &mut self,
        name: CowRcStr<'i>,
        input: &mut Parser<'i>,
        _: &ParserState,
    ) -> Result<(), Error> {
        // Only a custom property may be empty.
        if !name.starts_with("--") && input.is_exhausted() {
            return Err(input.new_error_for_next_token());
        }
        well_formed(input)
    }
}

impl<'i> RuleBodyItemParser<'i, (), ()> for Checker {
    fn parse_declarations(&self) -> bool {
        true
    }

    fn parse_qualified(&self) -> bool {
        true
    }
}

#[cfg(test)]
mod tests;
