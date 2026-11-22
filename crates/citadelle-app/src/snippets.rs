//! CSS snippets (see `GLOSSARY.md`, `docs/spec/user-css.md`): personal
//! stylesheets in the `snippets` folder beside the user file. This module
//! owns their discovery, the activation choices saved in app state, the
//! startup bypass and the resource policy (`policy`) each snippet passes
//! before it reaches the window. The frontend gets a `SnippetsView` and
//! applies its `applied` list as `<style>` elements after the built-in
//! styles. Repos never supply snippets: nothing here depends on the open repo.
//! The folder is watched on its own, like the user file (`config`), so edits
//! apply live whatever the repo refreshes do.

mod check;
pub mod policy;

pub use check::SnippetCheck;

use std::collections::BTreeMap;
use std::fs;
use std::io::{self, ErrorKind};
use std::path::{Path, PathBuf};
use std::sync::{Arc, Mutex};
use std::thread;
use std::time::Duration;

use citadelle_core::SnippetPrefs;
use notify_debouncer_mini::notify::{RecommendedWatcher, RecursiveMode};
use notify_debouncer_mini::{DebounceEventResult, Debouncer, new_debouncer};
use serde::Serialize;
use tauri::{AppHandle, Emitter, Runtime};

use crate::config::{DEBOUNCE, FileError};

/// The frontend listens for this event: the snippets changed.
pub const CHANGED_EVENT: &str = "snippets-changed";
/// The snippets folder, in the user folder.
pub const FOLDER: &str = "snippets";

/// A snippet in the Settings list.
#[derive(Debug, Clone, PartialEq, Eq, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct SnippetEntry {
    /// The filename, which is the snippet's identity.
    pub name: String,
    pub enabled: bool,
}

/// What the frontend sees of the snippets.
#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct SnippetsView {
    /// The snippets folder, for Open snippets folder.
    pub folder: String,
    /// The discovered snippets in effective order.
    pub snippets: Vec<SnippetEntry>,
    /// The CSS to apply, in order: the enabled snippets that loaded, after
    /// the resource policy. Empty when suspended or bypassed.
    pub applied: Vec<AppliedSnippet>,
    /// The startup bypass is on: no snippet styling this session.
    pub bypassed: bool,
    /// All snippets are suspended, a saved preference: no snippet styling
    /// until resumed.
    pub suspended: bool,
    /// The list is in a dragged order rather than alphabetical order.
    pub manual_order: bool,
    /// One per enabled snippet that fails to read.
    pub errors: Vec<FileError>,
}

/// One snippet's CSS as the window applies it.
#[derive(Debug, Clone, PartialEq, Eq, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct AppliedSnippet {
    pub name: String,
    pub css: String,
}

struct Inner {
    folder: PathBuf,
    state_path: PathBuf,
    bypassed: bool,
    /// The discovered snippets, in effective order.
    names: Vec<String>,
    prefs: SnippetPrefs,
    /// By name, the last version that loaded, after the resource policy.
    loaded: BTreeMap<String, String>,
    /// By name, why the current version can't be read.
    errors: BTreeMap<String, String>,
}

/// The snippets of the window, shared with the commands.
#[derive(Clone)]
pub struct Snippets {
    inner: Arc<Mutex<Inner>>,
    /// Keeps the folder watch alive.
    watcher: Arc<Mutex<Option<Debouncer<RecommendedWatcher>>>>,
}

impl Snippets {
    /// `bypassed` is the startup bypass: nothing is read or applied this
    /// session, and the saved preferences stay as they are.
    pub fn new(folder: PathBuf, state_path: PathBuf, bypassed: bool) -> Self {
        Self {
            inner: Arc::new(Mutex::new(Inner {
                folder,
                state_path,
                bypassed,
                names: Vec::new(),
                prefs: SnippetPrefs::default(),
                loaded: BTreeMap::new(),
                errors: BTreeMap::new(),
            })),
            watcher: Arc::default(),
        }
    }

    pub fn folder(&self) -> PathBuf {
        self.inner.lock().unwrap().folder.clone()
    }

    /// Discovers the snippets, reads the preferences and loads the enabled
    /// snippets.
    pub fn load(&self) -> SnippetsView {
        let mut inner = self.inner.lock().unwrap();
        inner.prefs = citadelle_core::load_snippet_prefs(&inner.state_path);
        inner.reload();
        drop(inner);
        self.view()
    }

    /// Loads the snippets and starts watching their folder, creating it so
    /// the first file is seen: each debounced burst of changes rediscovers
    /// and rereads the snippets and sends the frontend the new view. A save
    /// that replaces the file lands in one burst, so only a file still gone
    /// once the burst settles counts as deleted.
    pub fn start<R: Runtime>(&self, app: &AppHandle<R>) -> SnippetsView {
        let folder = self.folder();
        let _ = fs::create_dir_all(&folder);
        let snippets = self.clone();
        let app = app.clone();
        let debouncer = new_debouncer(DEBOUNCE, move |_: DebounceEventResult| {
            // Any change, overflow or watch error: reread everything.
            snippets.inner.lock().unwrap().reload();
            let _ = app.emit(CHANGED_EVENT, snippets.view());
        });
        let watcher = debouncer.ok().and_then(|mut debouncer| {
            debouncer
                .watcher()
                .watch(&folder, RecursiveMode::NonRecursive)
                .ok()?;
            Some(debouncer)
        });
        *self.watcher.lock().unwrap() = watcher;
        self.load()
    }

    /// Enables or disables snippet `name`, saves the choice and sends the
    /// frontend the new view.
    pub fn set_enabled<R: Runtime>(
        &self,
        app: &AppHandle<R>,
        name: &str,
        enabled: bool,
    ) -> Result<(), String> {
        self.save_prefs(
            app,
            "Snippet choice",
            |inner| {
                if inner.names.iter().any(|known| known == name) {
                    Ok(())
                } else {
                    Err(format!("No snippet \"{name}\""))
                }
            },
            |prefs| {
                if enabled {
                    prefs.enabled.insert(name.to_owned());
                } else {
                    prefs.enabled.remove(name);
                }
            },
        )
    }

    /// Suspends or resumes all snippets, saves it and sends the frontend the
    /// new view. The activation choices and the order stay as they are.
    pub fn set_suspended<R: Runtime>(
        &self,
        app: &AppHandle<R>,
        suspended: bool,
    ) -> Result<(), String> {
        self.save_prefs(
            app,
            "Snippet suspension",
            |_| Ok(()),
            |prefs| prefs.suspended = suspended,
        )
    }

    /// Puts the snippets in the dragged order `names`, which must list every
    /// discovered snippet once, saves it and sends the frontend the new view.
    /// Activation choices stay as they are.
    pub fn set_order<R: Runtime>(
        &self,
        app: &AppHandle<R>,
        names: Vec<String>,
    ) -> Result<(), String> {
        self.save_prefs(
            app,
            "Snippet order",
            |inner| {
                let mut given = names.clone();
                given.sort();
                let mut known = inner.names.clone();
                known.sort();
                if given == known {
                    Ok(())
                } else {
                    Err("The new order doesn't list the current snippets".to_owned())
                }
            },
            |prefs| {
                // Missing files keep their entries, after the listed ones.
                let missing = prefs
                    .order
                    .take()
                    .unwrap_or_default()
                    .into_iter()
                    .filter(|name| !names.contains(name));
                prefs.order = Some(names.iter().cloned().chain(missing).collect());
            },
        )
    }

    /// Returns to alphabetical order, saves it and sends the frontend the new
    /// view.
    pub fn reset_order<R: Runtime>(&self, app: &AppHandle<R>) -> Result<(), String> {
        self.save_prefs(app, "Snippet order", |_| Ok(()), |prefs| prefs.order = None)
    }

    /// The shape of every explicit preference change: once `check` accepts
    /// the current snippets, saves `change` (reporting a failure as "`what`
    /// not saved"), rereads the snippets and sends the frontend the new view.
    /// It saves in a bypassed session too: an explicit action is the user's
    /// choice, and suspending from a recovery launch is the way out.
    fn save_prefs<R: Runtime>(
        &self,
        app: &AppHandle<R>,
        what: &str,
        check: impl FnOnce(&Inner) -> Result<(), String>,
        change: impl FnOnce(&mut SnippetPrefs),
    ) -> Result<(), String> {
        {
            let mut inner = self.inner.lock().unwrap();
            check(&inner)?;
            inner.prefs = citadelle_core::update_snippet_prefs(&inner.state_path, change)
                .map_err(|error| format!("{what} not saved: {error}"))?;
            inner.reload();
        }
        let _ = app.emit(CHANGED_EVENT, self.view());
        Ok(())
    }

    pub fn view(&self) -> SnippetsView {
        let inner = self.inner.lock().unwrap();
        let enabled = |name: &String| inner.prefs.enabled.contains(name);
        let applied = if inner.off() {
            Vec::new()
        } else {
            inner
                .names
                .iter()
                .filter(|name| enabled(name))
                .filter_map(|name| {
                    let css = inner.loaded.get(name)?;
                    Some(AppliedSnippet {
                        name: name.clone(),
                        css: css.clone(),
                    })
                })
                .collect()
        };
        SnippetsView {
            folder: inner.folder.display().to_string(),
            snippets: inner
                .names
                .iter()
                .map(|name| SnippetEntry {
                    name: name.clone(),
                    enabled: enabled(name),
                })
                .collect(),
            applied,
            bypassed: inner.bypassed,
            suspended: inner.prefs.suspended,
            manual_order: inner.prefs.order.is_some(),
            errors: inner
                .names
                .iter()
                .filter_map(|name| {
                    Some(FileError {
                        file: inner.folder.join(name).display().to_string(),
                        message: inner.errors.get(name)?.clone(),
                    })
                })
                .collect(),
        }
    }
}

impl Inner {
    /// No snippet styling: bypassed this session or suspended.
    fn off(&self) -> bool {
        self.bypassed || self.prefs.suspended
    }

    /// Rediscovers the snippets and reads the enabled ones. A snippet that
    /// can't be read keeps its last loaded version; one that is gone or
    /// disabled keeps nothing. Suspended or bypassed, nothing is read or kept,
    /// so resuming never falls back on a version from before.
    fn reload(&mut self) {
        let discovered = discover(&self.folder);
        let Some(order) = &self.prefs.order else {
            self.names = discovered;
            return self.load_enabled();
        };
        // In manual order, new files come last, in alphabetical order.
        let newcomers: Vec<String> = discovered
            .iter()
            .filter(|name| !order.contains(name))
            .cloned()
            .collect();
        self.names = order
            .iter()
            .filter(|name| discovered.contains(name))
            .chain(&newcomers)
            .cloned()
            .collect();
        if !newcomers.is_empty() && !self.bypassed {
            self.remember(&newcomers);
        }
        self.load_enabled();
    }

    /// Appends new files to the saved manual order, so later ones come after
    /// them; the session keeps them even when the save fails.
    fn remember(&mut self, newcomers: &[String]) {
        let append = |order: &mut Vec<String>| {
            for name in newcomers {
                if !order.contains(name) {
                    order.push(name.clone());
                }
            }
        };
        let saved = citadelle_core::update_snippet_prefs(&self.state_path, |prefs| {
            if let Some(order) = &mut prefs.order {
                append(order);
            }
        });
        match saved {
            Ok(prefs) => self.prefs = prefs,
            Err(_) => {
                if let Some(order) = &mut self.prefs.order {
                    append(order);
                }
            }
        }
    }

    /// Reads the enabled snippets among `names`.
    fn load_enabled(&mut self) {
        if self.off() {
            self.loaded.clear();
            self.errors.clear();
            return;
        }
        let wanted: Vec<String> = self
            .names
            .iter()
            .filter(|name| self.prefs.enabled.contains(*name))
            .cloned()
            .collect();
        self.loaded.retain(|name, _| wanted.contains(name));
        self.errors.retain(|name, _| wanted.contains(name));
        for name in wanted {
            match read(&self.folder.join(&name)) {
                Ok(Some(bytes)) => {
                    let css = policy::filter_resources(&String::from_utf8_lossy(&bytes)).css;
                    self.loaded.insert(name.clone(), css);
                    self.errors.remove(&name);
                }
                Ok(None) => {
                    self.loaded.remove(&name);
                    self.errors.remove(&name);
                }
                Err(error) => {
                    self.errors
                        .insert(name.clone(), format!("Could not read {name}: {error}"));
                }
            }
        }
    }
}

/// The CSS files directly in `folder`, in alphabetical order.
fn discover(folder: &Path) -> Vec<String> {
    let Ok(entries) = fs::read_dir(folder) else {
        return Vec::new();
    };
    let mut names: Vec<String> = entries
        .flatten()
        .filter(|entry| entry.file_type().is_ok_and(|kind| kind.is_file()))
        .filter_map(|entry| entry.file_name().into_string().ok())
        .filter(|name| {
            Path::new(name)
                .extension()
                .is_some_and(|ext| ext.eq_ignore_ascii_case("css"))
        })
        .collect();
    names.sort_by(|a, b| a.to_lowercase().cmp(&b.to_lowercase()).then(a.cmp(b)));
    names
}

/// The file's bytes, `None` when it doesn't exist; a file held by another
/// program gets a few tries.
fn read(path: &Path) -> io::Result<Option<Vec<u8>>> {
    let mut attempt = 0;
    loop {
        match fs::read(path) {
            Ok(bytes) => return Ok(Some(bytes)),
            Err(error) if error.kind() == ErrorKind::NotFound => return Ok(None),
            Err(_) if attempt < 4 => {
                attempt += 1;
                thread::sleep(Duration::from_millis(50));
            }
            Err(error) => return Err(error),
        }
    }
}

#[cfg(test)]
mod tests;
