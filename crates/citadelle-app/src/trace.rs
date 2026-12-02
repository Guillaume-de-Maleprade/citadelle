//! The refresh trace (#165): a dev flag, `CITADELLE_TRACE_REFRESH=1`, that
//! prints to the terminal the paths behind each watcher batch, the
//! fingerprint gate's verdict and which frontend stores changed value on a
//! refresh. Off by default, and nothing is collected while it is off.

use std::path::PathBuf;
use std::sync::OnceLock;
use std::time::{Duration, SystemTime, UNIX_EPOCH};

use citadelle_git::watch::{Change, RepoChanges};

/// The environment variable that turns the trace on.
pub const FLAG: &str = "CITADELLE_TRACE_REFRESH";

/// Whether the trace is on, read once from `CITADELLE_TRACE_REFRESH`.
pub fn enabled() -> bool {
    static ON: OnceLock<bool> = OnceLock::new();
    *ON.get_or_init(|| flag_on(std::env::var(FLAG).ok().as_deref()))
}

/// The flag's value turns the trace on: `1`, `true`, `yes` or `on`.
fn flag_on(value: Option<&str>) -> bool {
    value.is_some_and(|value| {
        matches!(
            value.trim().to_ascii_lowercase().as_str(),
            "1" | "true" | "yes" | "on"
        )
    })
}

/// Prints one trace line to the terminal, with the time of day (UTC).
pub fn line(text: &str) {
    let now = SystemTime::now()
        .duration_since(UNIX_EPOCH)
        .unwrap_or_default();
    eprintln!("[trace {}] {text}", timestamp(now));
}

/// `HH:MM:SS.mmm` of the UTC time of day `since_epoch` points at.
fn timestamp(since_epoch: Duration) -> String {
    let seconds = since_epoch.as_secs() % 86_400;
    format!(
        "{:02}:{:02}:{:02}.{:03}",
        seconds / 3600,
        seconds / 60 % 60,
        seconds % 60,
        since_epoch.subsec_millis()
    )
}

/// One watcher event, as the trace keeps it: an overflow, or a path and the
/// change it was classified as (`None`: ignored).
#[derive(Debug, Clone, PartialEq, Eq)]
pub enum Seen {
    Overflow,
    Path(PathBuf, Option<Change>),
}

/// Traces one watcher batch of the repo at `root`: one line per path seen,
/// then the merged changes and whether the batch goes to the frontend.
pub fn trace_watcher_batch(root: &str, seen: &[Seen], changes: &RepoChanges) {
    for text in batch_lines(root, seen, changes) {
        line(&text);
    }
}

fn batch_lines(root: &str, seen: &[Seen], changes: &RepoChanges) -> Vec<String> {
    let mut lines: Vec<String> = seen
        .iter()
        .map(|event| match event {
            Seen::Overflow => format!("watch {root}: overflow or watch error"),
            Seen::Path(path, change) => {
                let path = path.display().to_string().replace('\\', "/");
                let change = change.map_or_else(|| "ignored".to_owned(), |c| format!("{c:?}"));
                format!("watch {root}: {path} -> {change}")
            }
        })
        .collect();
    let count = seen.len();
    let events = if count == 1 { "event" } else { "events" };
    let (kinds, verdict) = if changes.is_empty() {
        ("nothing".to_owned(), "dropped")
    } else {
        (change_kinds(changes), "sent")
    };
    lines.push(format!(
        "watch {root}: batch of {count} {events} -> {kinds}: {verdict}"
    ));
    lines
}

/// The kinds set in `changes`, as the frontend names them.
fn change_kinds(changes: &RepoChanges) -> String {
    [
        (changes.refs, "refs"),
        (changes.index, "index"),
        (changes.working_tree, "workingTree"),
        (changes.operation, "operation"),
        (changes.overflow, "overflow"),
    ]
    .into_iter()
    .filter_map(|(set, name)| set.then_some(name))
    .collect::<Vec<_>>()
    .join(", ")
}

/// The hook for the watcher's fingerprint gate (#167): whether the batch of
/// the repo at `root` was skipped (nothing changed) or emitted, and why.
#[expect(dead_code, reason = "the watcher's fingerprint gate (#167) calls it")]
pub fn trace_gate_verdict(root: &str, skipped: bool, reason: &str) {
    if enabled() {
        line(&gate_line(root, skipped, reason));
    }
}

#[cfg_attr(
    not(test),
    expect(dead_code, reason = "the watcher's fingerprint gate (#167) calls it")
)]
fn gate_line(root: &str, skipped: bool, reason: &str) -> String {
    let verdict = if skipped { "skipped" } else { "emitted" };
    format!("gate {root}: {verdict} ({reason})")
}

/// Whether the refresh trace is on, for the frontend's store lines.
#[tauri::command]
pub fn trace_refresh_enabled() -> bool {
    enabled()
}

/// Prints a frontend trace line (a refresh, a store that changed value).
#[tauri::command]
pub fn trace_refresh_log(text: String) {
    if enabled() {
        line(&format!("ui {text}"));
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn the_flag_is_on_for_one_true_yes_or_on() {
        for value in ["1", "true", "TRUE", "yes", "on", " 1 "] {
            assert!(flag_on(Some(value)), "{value}");
        }
        for value in ["", "0", "false", "no", "off", "2"] {
            assert!(!flag_on(Some(value)), "{value}");
        }
        assert!(!flag_on(None));
    }

    #[test]
    fn timestamps_read_as_utc_time_of_day_with_milliseconds() {
        // 2026-12-02 14:05:09.042 UTC.
        let at = Duration::from_millis(1_796_220_309_042);
        assert_eq!(timestamp(at), "14:05:09.042");
        assert_eq!(timestamp(Duration::ZERO), "00:00:00.000");
    }

    #[test]
    fn a_batch_lists_each_path_with_its_change_then_the_verdict() {
        let seen = [
            Seen::Path("C:/r/.git/index".into(), Some(Change::Index)),
            Seen::Path("C:/r/.git/index.lock".into(), None),
            Seen::Path("C:/r/src/a.rs".into(), Some(Change::WorkingTree)),
        ];
        let changes = RepoChanges {
            index: true,
            working_tree: true,
            ..RepoChanges::default()
        };
        assert_eq!(
            batch_lines("C:/r", &seen, &changes),
            [
                "watch C:/r: C:/r/.git/index -> Index",
                "watch C:/r: C:/r/.git/index.lock -> ignored",
                "watch C:/r: C:/r/src/a.rs -> WorkingTree",
                "watch C:/r: batch of 3 events -> index, workingTree: sent",
            ]
        );
    }

    #[test]
    fn a_batch_of_ignored_paths_is_dropped_and_an_overflow_shows() {
        let ignored = [Seen::Path("C:/r/.git/FETCH_HEAD".into(), None)];
        assert_eq!(
            batch_lines("C:/r", &ignored, &RepoChanges::default())
                .last()
                .unwrap(),
            "watch C:/r: batch of 1 event -> nothing: dropped"
        );
        let overflow = RepoChanges {
            overflow: true,
            ..RepoChanges::default()
        };
        assert_eq!(
            batch_lines("C:/r", &[Seen::Overflow], &overflow),
            [
                "watch C:/r: overflow or watch error",
                "watch C:/r: batch of 1 event -> overflow: sent",
            ]
        );
    }

    #[test]
    fn the_gate_line_names_the_verdict() {
        assert_eq!(
            gate_line("C:/r", true, "fingerprint unchanged"),
            "gate C:/r: skipped (fingerprint unchanged)"
        );
        assert_eq!(
            gate_line("C:/r", false, "overflow"),
            "gate C:/r: emitted (overflow)"
        );
    }
}
