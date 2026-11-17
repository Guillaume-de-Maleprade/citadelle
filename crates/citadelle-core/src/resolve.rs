//! Variable resolution and quoting (spec §6.3): an action's command with every
//! `${name}` filled from the selection, each value quoted for POSIX `sh`.

use std::fmt;

use serde::Deserialize;

/// What the user has picked in the window, as far as it fills variables
/// (spec §6.2).
#[derive(Debug, Clone, Default, PartialEq, Eq, Deserialize)]
#[serde(rename_all = "camelCase", tag = "kind")]
pub enum Selection {
    #[default]
    Nothing,
    /// One or more commits, oldest first (the order `${shas}` expands in).
    Commits { shas: Vec<String> },
    /// One or more files in list order (`${files}`), with the commit they
    /// show in; `sha` is `None` in the working directory.
    Files {
        files: Vec<String>,
        sha: Option<String>,
    },
    /// The branch right-clicked (`${branch}`), not the current one.
    Branch { branch: String },
}

impl Selection {
    /// Whether several items are selected, and which variables take them.
    fn plural(&self) -> Option<[&'static str; 2]> {
        match self {
            Selection::Commits { shas } if shas.len() > 1 => Some(["sha", "shas"]),
            Selection::Files { files, .. } if files.len() > 1 => Some(["file", "files"]),
            _ => None,
        }
    }
}

/// Everything a command can be filled from.
#[derive(Debug, Clone, Copy)]
pub struct Context<'a> {
    /// `${repo}`: the repo folder, as `git rev-parse --show-toplevel` prints it.
    pub repo: &'a str,
    /// `${head}`: the current branch; `None` when HEAD is detached.
    pub head: Option<&'a str>,
    pub selection: &'a Selection,
}

/// Why an action can't run for the current selection (spec §6.5).
#[derive(Debug, Clone, PartialEq, Eq)]
pub enum Greyed {
    /// A variable it uses can't be filled.
    Needs(String),
    /// Several items are selected and it isn't `multi`.
    OneItemOnly,
}

impl fmt::Display for Greyed {
    fn fmt(&self, f: &mut fmt::Formatter<'_>) -> fmt::Result {
        match self {
            Greyed::Needs(name) => write!(f, "Needs ${{{name}}}"),
            Greyed::OneItemOnly => f.write_str("Works on one item only"),
        }
    }
}

/// `command` with every `${name}` replaced by its quoted value; plural
/// variables expand to every value, quoted, separated by spaces. The text
/// around variables is left as written.
pub fn resolve(command: &str, multi: bool, context: &Context) -> Result<String, Greyed> {
    let plural = context.selection.plural();
    let mut resolved = String::with_capacity(command.len());
    let mut rest = command;
    while let Some(start) = rest.find("${") {
        let after = &rest[start + 2..];
        let Some(end) = after.find('}') else { break };
        let name = &after[..end];
        if !multi && plural.is_some_and(|names| names.contains(&name)) {
            return Err(Greyed::OneItemOnly);
        }
        let values = values(name, context).ok_or_else(|| Greyed::Needs(name.to_owned()))?;
        resolved.push_str(&rest[..start]);
        let quoted: Vec<String> = values.iter().map(|value| quote(value)).collect();
        resolved.push_str(&quoted.join(" "));
        rest = &after[end + 1..];
    }
    resolved.push_str(rest);
    Ok(resolved)
}

/// The values `${name}` takes, or `None` when it can't be filled.
fn values<'a>(name: &str, context: &Context<'a>) -> Option<Vec<&'a str>> {
    let all = |values: &'a [String]| values.iter().map(String::as_str).collect::<Vec<_>>();
    let one = |values: &'a [String]| (values.len() == 1).then(|| all(values));
    let some = |values: &'a [String]| (!values.is_empty()).then(|| all(values));
    match (name, context.selection) {
        ("repo", _) => Some(vec![context.repo]),
        ("head", _) => context
            .head
            .filter(|head| !head.is_empty())
            .map(|head| vec![head]),
        ("sha", Selection::Commits { shas }) => one(shas),
        ("shas", Selection::Commits { shas }) => some(shas),
        ("sha", Selection::Files { sha, .. }) => sha.as_deref().map(|sha| vec![sha]),
        ("file", Selection::Files { files, .. }) => one(files),
        ("files", Selection::Files { files, .. }) => some(files),
        ("branch", Selection::Branch { branch }) => Some(vec![branch.as_str()]),
        _ => None,
    }
}

/// `value` quoted for POSIX `sh`: wrapped in `'…'`, each `'` written as `'\''`.
pub fn quote(value: &str) -> String {
    format!("'{}'", value.replace('\'', r"'\''"))
}

#[cfg(test)]
mod tests {
    use super::*;

    const REPO: &str = "C:/work/my repo";

    fn commits(shas: &[&str]) -> Selection {
        Selection::Commits {
            shas: shas.iter().map(|sha| sha.to_string()).collect(),
        }
    }

    fn ctx<'a>(head: Option<&'a str>, selection: &'a Selection) -> Context<'a> {
        Context {
            repo: REPO,
            head,
            selection,
        }
    }

    #[test]
    fn fills_repo_and_head_quoted_and_keeps_the_text_around_them() {
        let selection = Selection::Nothing;
        let resolved = resolve(
            "git push -u origin ${head} # in ${repo}",
            false,
            &ctx(Some("feat/x"), &selection),
        );
        assert_eq!(
            resolved,
            Ok("git push -u origin 'feat/x' # in 'C:/work/my repo'".to_owned())
        );
    }

    #[test]
    fn a_detached_head_leaves_head_unfilled() {
        let selection = Selection::Nothing;
        let resolved = resolve("git push -u origin ${head}", false, &ctx(None, &selection));
        assert_eq!(resolved, Err(Greyed::Needs("head".to_owned())));
    }

    #[test]
    fn sha_needs_a_selected_commit() {
        let selection = Selection::Nothing;
        let resolved = resolve("git show ${sha}", false, &ctx(Some("main"), &selection));
        assert_eq!(resolved, Err(Greyed::Needs("sha".to_owned())));
    }

    #[test]
    fn sha_takes_the_one_selected_commit() {
        let selection = commits(&["abc123"]);
        let resolved = resolve("git show ${sha}", false, &ctx(Some("main"), &selection));
        assert_eq!(resolved, Ok("git show 'abc123'".to_owned()));
    }

    #[test]
    fn shas_expand_in_the_given_order_each_quoted_space_separated() {
        let selection = commits(&["old", "mid", "new"]);
        let resolved = resolve(
            "git cherry-pick ${shas}",
            true,
            &ctx(Some("main"), &selection),
        );
        assert_eq!(resolved, Ok("git cherry-pick 'old' 'mid' 'new'".to_owned()));
    }

    #[test]
    fn several_commits_on_an_action_that_is_not_multi_work_on_one_item_only() {
        let selection = commits(&["a", "b"]);
        let resolved = resolve("git show ${sha}", false, &ctx(Some("main"), &selection));
        assert_eq!(resolved, Err(Greyed::OneItemOnly));
    }

    #[test]
    fn several_commits_dont_grey_an_action_that_uses_no_selection_variable() {
        let selection = commits(&["a", "b"]);
        let resolved = resolve(
            "git fetch --all --prune",
            false,
            &ctx(Some("main"), &selection),
        );
        assert_eq!(resolved, Ok("git fetch --all --prune".to_owned()));
    }

    #[test]
    fn an_unknown_name_stays_unfilled() {
        let selection = Selection::Nothing;
        let resolved = resolve(
            "git switch -c ${name}",
            false,
            &ctx(Some("main"), &selection),
        );
        assert_eq!(resolved, Err(Greyed::Needs("name".to_owned())));
    }

    fn files(files: &[&str], sha: Option<&str>) -> Selection {
        Selection::Files {
            files: files.iter().map(|file| file.to_string()).collect(),
            sha: sha.map(str::to_owned),
        }
    }

    #[test]
    fn file_takes_the_one_selected_file() {
        let selection = files(&["src/app.ts"], None);
        let resolved = resolve("code ${file}", false, &ctx(Some("main"), &selection));
        assert_eq!(resolved, Ok("code 'src/app.ts'".to_owned()));
    }

    #[test]
    fn files_expand_in_list_order() {
        let selection = files(&["b.ts", "a.ts", "c.ts"], None);
        let resolved = resolve("git add ${files}", true, &ctx(Some("main"), &selection));
        assert_eq!(resolved, Ok("git add 'b.ts' 'a.ts' 'c.ts'".to_owned()));
    }

    #[test]
    fn several_files_on_an_action_that_is_not_multi_work_on_one_item_only() {
        let selection = files(&["a.ts", "b.ts"], None);
        let resolved = resolve("code ${file}", false, &ctx(Some("main"), &selection));
        assert_eq!(resolved, Err(Greyed::OneItemOnly));
    }

    #[test]
    fn a_file_inside_a_commit_fills_sha() {
        let selection = files(&["a.ts"], Some("abc123"));
        let resolved = resolve(
            "git show ${sha}:${file}",
            false,
            &ctx(Some("main"), &selection),
        );
        assert_eq!(resolved, Ok("git show 'abc123':'a.ts'".to_owned()));
    }

    #[test]
    fn a_file_in_the_working_directory_leaves_sha_unfilled() {
        let selection = files(&["a.ts"], None);
        let resolved = resolve(
            "git show ${sha}:${file}",
            false,
            &ctx(Some("main"), &selection),
        );
        assert_eq!(resolved, Err(Greyed::Needs("sha".to_owned())));
    }

    #[test]
    fn a_file_selection_leaves_shas_and_branch_unfilled() {
        let selection = files(&["a.ts"], Some("abc123"));
        let context = ctx(Some("main"), &selection);
        assert_eq!(
            resolve("x ${shas}", true, &context),
            Err(Greyed::Needs("shas".to_owned()))
        );
        assert_eq!(
            resolve("x ${branch}", false, &context),
            Err(Greyed::Needs("branch".to_owned()))
        );
    }

    #[test]
    fn branch_takes_the_branch_right_clicked_not_the_current_one() {
        let selection = Selection::Branch {
            branch: "origin/feature/x".to_owned(),
        };
        let resolved = resolve(
            "git merge ${branch} # on ${head}",
            false,
            &ctx(Some("main"), &selection),
        );
        assert_eq!(
            resolved,
            Ok("git merge 'origin/feature/x' # on 'main'".to_owned())
        );
    }

    #[test]
    fn commits_leave_file_and_branch_unfilled() {
        let selection = commits(&["abc"]);
        let context = ctx(Some("main"), &selection);
        assert_eq!(
            resolve("x ${file}", false, &context),
            Err(Greyed::Needs("file".to_owned()))
        );
        assert_eq!(
            resolve("x ${branch}", false, &context),
            Err(Greyed::Needs("branch".to_owned()))
        );
    }

    #[test]
    fn greyed_reasons_read_as_the_tooltip_says() {
        assert_eq!(Greyed::Needs("sha".to_owned()).to_string(), "Needs ${sha}");
        assert_eq!(Greyed::OneItemOnly.to_string(), "Works on one item only");
    }

    #[test]
    fn quotes_a_plain_value_in_single_quotes() {
        assert_eq!(quote("main"), "'main'");
    }

    #[test]
    fn writes_each_single_quote_as_close_escape_reopen() {
        assert_eq!(quote("it's"), r"'it'\''s'");
    }

    #[test]
    fn leaves_dollars_spaces_and_double_quotes_inert() {
        assert_eq!(quote(r#"a "b" $HOME `x`"#), r#"'a "b" $HOME `x`'"#);
    }
}
