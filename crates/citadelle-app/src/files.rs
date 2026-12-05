//! Config-file opening (§26): external processes use the shared setup and
//! their jobs stay owned by the app so an editor can outlive its launcher.

use std::path::{Path, PathBuf};
use std::process::Command;
use std::sync::{Arc, Mutex};

use citadelle_git::process::{self, Process};
use tauri::{State, Url};

/// Opens `folder` in the system file manager, off the async runtime: the
/// Open … folder commands.
pub async fn open_folder(files: State<'_, Arc<OpenFiles>>, folder: PathBuf) -> Result<(), String> {
    let files = files.inner().clone();
    crate::blocking(move || files.open_folder(&folder)).await
}

/// Opens an http(s) `url` in the default browser: links in the update
/// prompt's release notes (#203). Other schemes are refused, so a link
/// can never start a program.
#[tauri::command]
pub async fn open_link(files: State<'_, Arc<OpenFiles>>, url: String) -> Result<(), String> {
    let url = web_link(&url)?;
    let files = files.inner().clone();
    crate::blocking(move || files.open_url(&url)).await
}

/// `value` as a URL, when it is an http or https one.
pub fn web_link(value: &str) -> Result<Url, String> {
    let url = Url::parse(value).map_err(|error| format!("Not a link ({value}): {error}"))?;
    match url.scheme() {
        "http" | "https" => Ok(url),
        scheme => Err(format!(
            "Links must use http or https, not {scheme}: {value}"
        )),
    }
}

#[derive(Default)]
pub struct OpenFiles(Mutex<Vec<Process>>);

impl OpenFiles {
    pub fn open(&self, path: &Path, line: usize) -> Result<(), String> {
        let mut command = open_command(path, line, find_code().as_deref())?;
        self.spawn(&mut command)
    }

    /// Opens `folder` in the system file manager, creating it when missing.
    pub fn open_folder(&self, folder: &Path) -> Result<(), String> {
        std::fs::create_dir_all(folder).map_err(|error| error.to_string())?;
        #[cfg(windows)]
        let mut command = process::command("explorer.exe", folder);
        #[cfg(target_os = "macos")]
        let mut command = process::command("open", folder);
        #[cfg(all(not(windows), not(target_os = "macos")))]
        let mut command = process::command("xdg-open", folder);
        command.arg(folder);
        self.spawn(&mut command)
    }

    /// Opens `url` in the default browser.
    pub fn open_url(&self, url: &Url) -> Result<(), String> {
        let dir = std::env::temp_dir();
        #[cfg(windows)]
        let mut command = process::command("explorer.exe", &dir);
        #[cfg(target_os = "macos")]
        let mut command = process::command("open", &dir);
        #[cfg(all(not(windows), not(target_os = "macos")))]
        let mut command = process::command("xdg-open", &dir);
        command.arg(url.as_str());
        self.spawn(&mut command)
    }

    fn spawn(&self, command: &mut Command) -> Result<(), String> {
        let process = Process::spawn(command).map_err(|error| error.to_string())?;
        // A code/explorer launcher can exit before its editor. Keep the job
        // alive until app shutdown rather than killing that editor on return.
        let mut jobs = self.0.lock().unwrap();
        for job in jobs.iter_mut() {
            let _ = job.try_wait();
        }
        jobs.push(process);
        Ok(())
    }
}

fn find_code() -> Option<PathBuf> {
    let path = std::env::var_os("PATH")?;
    std::env::split_paths(&path)
        .flat_map(|dir| ["code", "code.exe", "code.cmd", "code.bat"].map(|name| dir.join(name)))
        .find(|path| path.is_file())
}

/// Build an external-file request at the process boundary. Arguments are kept
/// separate; shell-script launchers receive a quoted literal, never file text.
pub fn open_command(path: &Path, line: usize, code: Option<&Path>) -> Result<Command, String> {
    let dir = path
        .parent()
        .filter(|dir| dir.is_dir())
        .map(Path::to_path_buf)
        .unwrap_or_else(std::env::temp_dir);
    let Some(code) = code else {
        #[cfg(windows)]
        let mut command = process::command("explorer.exe", &dir);
        #[cfg(target_os = "macos")]
        let mut command = process::command("open", &dir);
        #[cfg(all(not(windows), not(target_os = "macos")))]
        let mut command = process::command("xdg-open", &dir);
        command.arg(path);
        return Ok(command);
    };
    let target = format!("{}:{}", path.display(), line.max(1));
    #[cfg(windows)]
    if matches!(
        code.extension().and_then(|ext| ext.to_str()),
        Some("cmd" | "bat")
    ) {
        let literal = |text: &str| format!("'{}'", text.replace('\'', "''"));
        let mut command = process::command("powershell.exe", &dir);
        command
            .args(["-NoProfile", "-NonInteractive", "-Command"])
            .arg(format!(
                "& {} --goto {}",
                literal(&code.to_string_lossy()),
                literal(&target)
            ));
        return Ok(command);
    }
    if code
        .extension()
        .is_some_and(|ext| ext.eq_ignore_ascii_case("exe"))
    {
        let mut command = process::command(code, &dir);
        command.args(["--goto", &target]);
        return Ok(command);
    }
    let shell = process::sh().map_err(|error| error.to_string())?;
    let mut command = process::command(shell, &dir);
    // VS Code on Windows normally provides an extensionless sh launcher.
    command.arg("-c").arg(format!(
        "exec {} --goto {}",
        citadelle_core::quote(&code.to_string_lossy().replace('\\', "/")),
        citadelle_core::quote(&target.replace('\\', "/"))
    ));
    Ok(command)
}

#[cfg(test)]
mod tests {
    use super::*;
    use std::path::Path;

    #[test]
    fn file_opening_uses_code_at_the_entry_line_or_the_default_app_without_a_line() {
        let path = Path::new("C:/my repo/config.toml");
        let code = Path::new("C:/editor/code.exe");
        let command = open_command(path, 17, Some(code)).unwrap();
        assert_eq!(command.get_program(), code.as_os_str());
        assert_eq!(
            command.get_args().collect::<Vec<_>>(),
            ["--goto", "C:/my repo/config.toml:17"]
        );
        let command = open_command(path, 17, None).unwrap();
        assert_eq!(command.get_args().collect::<Vec<_>>(), [path.as_os_str()]);
        assert!(
            command
                .get_envs()
                .any(|(key, value)| key == "GIT_TERMINAL_PROMPT"
                    && value == Some(std::ffi::OsStr::new("0")))
        );
    }

    #[test]
    fn only_http_and_https_links_open() {
        let url = web_link("https://github.com/owner/repo/pull/198").unwrap();
        assert_eq!(url.as_str(), "https://github.com/owner/repo/pull/198");
        assert!(web_link("http://example.com/").is_ok());
        assert!(web_link("file:///C:/Windows/System32/calc.exe").is_err());
        assert!(web_link("javascript:alert(1)").is_err());
        assert!(web_link("not a link").is_err());
    }
}
