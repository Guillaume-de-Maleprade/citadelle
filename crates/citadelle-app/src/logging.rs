//! The log file (#192): what a user sends when something breaks. It sits in
//! the app's log folder (`%LOCALAPPDATA%\<identifier>\logs` on Windows) as
//! `citadelle.log`, rotated at 1 MB with the four previous files kept, and
//! holds the app's diagnostics, Rust panics and frontend errors.

use std::sync::Arc;

use tauri::plugin::TauriPlugin;
use tauri::{AppHandle, Manager, Runtime, State};
use tauri_plugin_log::{RotationStrategy, Target, TargetKind, TimezoneStrategy};

use crate::files::OpenFiles;

/// The log file's name, without its `.log` extension.
const FILE_NAME: &str = "citadelle";
/// The size at which the log file rotates.
const MAX_FILE_SIZE: u128 = 1_000_000;
/// How many rotated files are kept beside the current one.
const KEPT_FILES: usize = 4;

/// The logger: the log file, and the terminal too in a dev build (a release
/// build has no console).
pub fn plugin<R: Runtime>() -> TauriPlugin<R> {
    let mut targets = vec![Target::new(TargetKind::LogDir {
        file_name: Some(FILE_NAME.to_owned()),
    })];
    if cfg!(debug_assertions) {
        targets.push(Target::new(TargetKind::Stderr));
    }
    tauri_plugin_log::Builder::new()
        .clear_targets()
        .targets(targets)
        .level(log::LevelFilter::Info)
        .max_file_size(MAX_FILE_SIZE)
        .rotation_strategy(RotationStrategy::KeepSome(KEPT_FILES))
        .timezone_strategy(TimezoneStrategy::UseLocal)
        .build()
}

/// Logs every Rust panic with its message and location, then runs the hook
/// that was there before (the terminal message in a dev build).
///
/// Known gap: a panic before [`plugin`] is registered (argument parsing, the
/// single-instance plugin) finds no logger yet, so it leaves no line in the
/// log file, and a release build has no console for the previous hook's
/// message. Writing it out would mean finding the log folder without Tauri;
/// that early code is small enough not to warrant it.
pub fn install_panic_hook() {
    let previous = std::panic::take_hook();
    std::panic::set_hook(Box::new(move |info| {
        log::error!("{}", panic_line(info));
        previous(info);
    }));
}

/// `panic at <file>:<line>:<column>: <message>`.
fn panic_line(info: &std::panic::PanicHookInfo) -> String {
    let message = info
        .payload()
        .downcast_ref::<&str>()
        .copied()
        .or_else(|| info.payload().downcast_ref::<String>().map(String::as_str))
        .unwrap_or("(no message)");
    match info.location() {
        Some(at) => format!(
            "panic at {}:{}:{}: {message}",
            at.file(),
            at.line(),
            at.column()
        ),
        None => format!("panic: {message}"),
    }
}

/// A frontend error: a thrown error or an unhandled promise rejection.
#[tauri::command]
pub fn log_frontend_error(message: String) {
    log::error!(target: "frontend", "{message}");
}

/// The command palette's Open log folder.
#[tauri::command]
pub async fn open_log_folder(
    app: AppHandle,
    files: State<'_, Arc<OpenFiles>>,
) -> Result<(), String> {
    let folder = app
        .path()
        .app_log_dir()
        .map_err(|error| error.to_string())?;
    crate::files::open_folder(files, folder).await
}

#[cfg(test)]
mod tests {
    use std::sync::Mutex;

    use super::*;

    /// Keeps every record logged, as the log file would.
    struct Capture(Mutex<Vec<(log::Level, String)>>);

    impl log::Log for Capture {
        fn enabled(&self, _: &log::Metadata) -> bool {
            true
        }
        fn log(&self, record: &log::Record) {
            self.0
                .lock()
                .unwrap()
                .push((record.level(), record.args().to_string()));
        }
        fn flush(&self) {}
    }

    #[test]
    fn a_panic_leaves_an_error_line_with_its_message_and_location() {
        let capture: &'static Capture = Box::leak(Box::new(Capture(Mutex::default())));
        log::set_logger(capture).unwrap();
        log::set_max_level(log::LevelFilter::Trace);
        install_panic_hook();

        let line = line!() + 1;
        let _ = std::panic::catch_unwind(|| panic!("the tree is gone"));

        // The panic sits at column 45 of that line.
        let expected = format!("panic at {}:{line}:45: the tree is gone", file!());
        let records = capture.0.lock().unwrap();
        assert!(
            records.contains(&(log::Level::Error, expected.clone())),
            "{expected} not in {records:?}"
        );
    }
}
