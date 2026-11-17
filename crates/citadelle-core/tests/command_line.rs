//! The command line on PATH (spec §28.3): Settings adds or removes the folder
//! holding `citadelle.exe` on the user PATH, and the optional `cit` alias.
//! The PATH here is a fake; the real one is the registry's, behind the same
//! `UserPath` seam.

use std::path::Path;

use citadelle_core::{CommandLine, UserPath};

/// A user PATH held in memory, counting writes.
#[derive(Default)]
struct FakePath {
    value: Option<String>,
    writes: usize,
}

impl FakePath {
    fn holding(value: &str) -> FakePath {
        FakePath {
            value: Some(value.to_owned()),
            writes: 0,
        }
    }
}

impl UserPath for &mut FakePath {
    fn read(&self) -> std::io::Result<Option<String>> {
        Ok(self.value.clone())
    }

    fn write(&mut self, value: &str) -> std::io::Result<()> {
        self.value = Some(value.to_owned());
        self.writes += 1;
        Ok(())
    }
}

const FOLDER: &str = r"C:\Program Files\Citadelle";

fn command_line(path: &mut FakePath) -> CommandLine<&mut FakePath> {
    CommandLine::new(Path::new(FOLDER), path)
}

#[test]
fn add_to_path_appends_the_folder_after_the_existing_entries() {
    let mut path = FakePath::holding(r"C:\Tools;C:\Users\me\bin");

    command_line(&mut path).add_to_path().unwrap();

    assert_eq!(
        path.value.as_deref(),
        Some(r"C:\Tools;C:\Users\me\bin;C:\Program Files\Citadelle")
    );
}

#[test]
fn add_to_path_on_a_missing_or_empty_path_writes_only_the_folder() {
    for start in [None, Some(""), Some(";")] {
        let mut path = FakePath {
            value: start.map(str::to_owned),
            writes: 0,
        };

        command_line(&mut path).add_to_path().unwrap();

        assert_eq!(path.value.as_deref(), Some(FOLDER), "{start:?}");
    }
}

#[test]
fn add_to_path_after_a_trailing_separator_adds_no_empty_entry() {
    let mut path = FakePath::holding(r"C:\Tools;");

    command_line(&mut path).add_to_path().unwrap();

    assert_eq!(
        path.value.as_deref(),
        Some(r"C:\Tools;C:\Program Files\Citadelle")
    );
}

#[test]
fn add_to_path_never_adds_the_folder_twice() {
    for already in [
        r"C:\Tools;C:\Program Files\Citadelle",
        r"c:\program files\citadelle\;C:\Tools",
        r"C:/Program Files/Citadelle",
    ] {
        let mut path = FakePath::holding(already);

        command_line(&mut path).add_to_path().unwrap();

        assert_eq!(path.value.as_deref(), Some(already));
        assert_eq!(path.writes, 0, "{already}");
    }
}

#[test]
fn remove_from_path_drops_every_entry_naming_the_folder_and_keeps_the_rest() {
    let mut path = FakePath::holding(
        r"C:\Tools;c:\program files\citadelle\;%USERPROFILE%\bin;C:\Program Files\Citadelle",
    );

    command_line(&mut path).remove_from_path().unwrap();

    assert_eq!(path.value.as_deref(), Some(r"C:\Tools;%USERPROFILE%\bin"));
}

#[test]
fn remove_from_path_writes_nothing_when_the_folder_is_not_on_it() {
    for start in [None, Some(r"C:\Tools;C:\Program Files\Citadelle Old")] {
        let mut path = FakePath {
            value: start.map(str::to_owned),
            writes: 0,
        };

        command_line(&mut path).remove_from_path().unwrap();

        assert_eq!(path.value.as_deref(), start);
        assert_eq!(path.writes, 0);
    }
}

#[test]
fn the_state_shows_the_folder_and_whether_it_is_on_the_path() {
    let mut path = FakePath::holding(r"C:\Tools");
    let mut line = command_line(&mut path);
    let off = line.state().unwrap();
    assert_eq!(off.folder, FOLDER);
    assert!(!off.on_path);

    line.add_to_path().unwrap();
    assert!(line.state().unwrap().on_path);

    line.remove_from_path().unwrap();
    assert!(!line.state().unwrap().on_path);
}

#[test]
fn the_cit_alias_is_a_cmd_file_next_to_the_binary_that_runs_it() {
    let folder = tempfile::tempdir().unwrap();
    let mut path = FakePath::default();
    let line = CommandLine::new(folder.path(), &mut path);
    assert!(!line.state().unwrap().alias);

    line.set_alias(true).unwrap();

    assert_eq!(
        std::fs::read_to_string(folder.path().join("cit.cmd")).unwrap(),
        "@\"%~dp0citadelle.exe\" %*\r\n"
    );
    assert!(line.state().unwrap().alias);
    line.set_alias(true).unwrap();
    assert!(line.state().unwrap().alias, "adding it again is harmless");
}

#[test]
fn removing_the_cit_alias_deletes_the_file_and_never_the_binary() {
    let folder = tempfile::tempdir().unwrap();
    std::fs::write(folder.path().join("citadelle.exe"), "binary").unwrap();
    let mut path = FakePath::default();
    let line = CommandLine::new(folder.path(), &mut path);
    line.set_alias(true).unwrap();

    line.set_alias(false).unwrap();

    assert!(!folder.path().join("cit.cmd").exists());
    assert!(folder.path().join("citadelle.exe").exists());
    assert!(!line.state().unwrap().alias);
    line.set_alias(false).unwrap();
}
