//! Action writes (spec §29.1): the one set of operations the action editor,
//! the CLI and the MCP server call. Each goes through the save procedure
//! (§5.4), records a config change (§29.2), keeps a trusted repo file
//! trusted (§32.1), and returns the resulting effective action.

use std::collections::BTreeSet;
use std::fs;
use std::path::{Path, PathBuf};

use serde::Serialize;
use toml_edit::{DocumentMut, Item, Table};

use crate::builtins;
use crate::changes::{self, ConfigChange, USER_FILE, Writer};
use crate::editor_fields::{
    EditorCheck, EditorFields, FieldDiff, check_editor_fields, field_diffs, fields_block,
    fields_changes,
};
use crate::entry;
use crate::model::{Action, Layer};
use crate::parse::parse_layer;
use crate::save::{SaveError, display_name, prepare};
use crate::set::ConfigSet;
use crate::state::user_folder;
use crate::trust::{Trust, hash_repo_file, load_trust_history, update_trust_history};

pub(crate) const USER_FILE_NAME: &str = "config.toml";
const STATE_FILE_NAME: &str = "state.json";
const CHANGES_FOLDER: &str = "changes";

/// The config file a write goes to: the user file unless asked otherwise.
#[derive(Debug, Clone, PartialEq, Eq)]
pub enum Target {
    User,
    Repo(RepoFile),
}

impl Target {
    /// The layer the target file is.
    pub fn layer(&self) -> Layer {
        match self {
            Target::User => Layer::User,
            Target::Repo(_) => Layer::Repo,
        }
    }

    /// The repo file, for a repo target.
    pub fn repo_file(&self) -> Option<&RepoFile> {
        match self {
            Target::User => None,
            Target::Repo(repo) => Some(repo),
        }
    }

    /// The target file's path; `user_file` is where the user file lives.
    fn path(&self, user_file: PathBuf) -> PathBuf {
        match self {
            Target::User => user_file,
            Target::Repo(repo) => repo.path.clone(),
        }
    }

    /// The `file` a config change to this target records: `"user"`, or the
    /// repo file as error text names it.
    fn change_file(&self) -> String {
        match self {
            Target::User => USER_FILE.to_owned(),
            Target::Repo(repo) => display_name(&repo.path, Layer::Repo),
        }
    }
}

/// A repo's repo file, and the key of its trust record in app state.
#[derive(Debug, Clone, PartialEq, Eq)]
pub struct RepoFile {
    /// `.citadelle.toml` at the root of the working tree.
    pub path: PathBuf,
    /// The repo's common git dir (spec §8).
    pub trust_key: String,
}

/// One field an update changes. `value` is written as TOML writes it
/// (`"Ship"`, `["toolbar"]`, `true`).
#[derive(Debug, Clone, PartialEq, Eq)]
pub enum FieldChange {
    Set { field: String, value: String },
    Unset { field: String },
}

/// One config change as the editor's History shows it.
#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct ConfigChangeView {
    #[serde(flatten)]
    pub change: ConfigChange,
    pub fields: Vec<FieldDiff>,
    pub undoable: bool,
}

/// What a write did.
#[derive(Debug, Clone)]
pub struct Written {
    /// The file written, as error text names it.
    pub file: String,
    /// The resulting effective action; `None` when it no longer exists.
    pub action: Option<Action>,
    /// The recorded change; `None` when the write changed nothing.
    pub change: Option<ConfigChange>,
}

#[derive(Debug, thiserror::Error)]
pub enum WriteError {
    /// Nothing was written: the write breaks a rule, or the file fails to
    /// load, or another process holds it.
    #[error("{0}")]
    Refused(String),
    /// The input itself is not TOML, or not the shape asked for.
    #[error("{0}")]
    BadInput(String),
}

impl From<SaveError> for WriteError {
    fn from(error: SaveError) -> Self {
        WriteError::Refused(error.to_string())
    }
}

/// The user folder (`%APPDATA%\Citadelle`): the user file, app state and the
/// config change history.
#[derive(Debug, Clone)]
pub struct ConfigStore {
    folder: PathBuf,
}

impl Default for ConfigStore {
    fn default() -> Self {
        Self::new(user_folder())
    }
}

impl ConfigStore {
    pub fn new(folder: impl Into<PathBuf>) -> Self {
        Self {
            folder: folder.into(),
        }
    }

    pub fn user_file(&self) -> PathBuf {
        self.folder.join(USER_FILE_NAME)
    }

    pub fn state_file(&self) -> PathBuf {
        self.folder.join(STATE_FILE_NAME)
    }

    /// The folder holding the config change history.
    pub fn changes_folder(&self) -> PathBuf {
        self.folder.join(CHANGES_FOLDER)
    }

    /// Appends the action read from `block`, one `[[action]]` TOML block.
    /// Refused if its id is already in the target file; an id from a lower
    /// layer makes it an override.
    pub fn add(&self, target: &Target, writer: Writer, block: &str) -> Result<Written, WriteError> {
        let table = entry::parse_block(block).map_err(WriteError::BadInput)?;
        let Some(id) = entry::id_of(&table).map(str::to_owned) else {
            return Err(WriteError::Refused(
                "action: id: expected a string id".to_owned(),
            ));
        };
        let file = self.file_name(target);
        self.write(target, writer, &id, None, |document, _| {
            if entry::find(document, &id).is_some() {
                return Err(WriteError::Refused(format!(
                    "action \"{id}\" is already in {file}; update it instead"
                )));
            }
            entry::append(document, table);
            Ok(())
        })
    }

    /// Changes the given fields of the action's entry in the target file. On
    /// an action from a lower layer it writes an override holding only the
    /// changed fields; a field set back to the lower layer's value leaves the
    /// override, and an override left with nothing to change is removed.
    pub fn update(
        &self,
        target: &Target,
        writer: Writer,
        id: &str,
        changes: &[FieldChange],
    ) -> Result<Written, WriteError> {
        let mut edits = Vec::new();
        for change in changes {
            match change {
                FieldChange::Set { field, value } => {
                    refuse_id(field)?;
                    let value = entry::parse_value(field, value).map_err(WriteError::BadInput)?;
                    edits.push((field.as_str(), Some(value)));
                }
                FieldChange::Unset { field } => {
                    refuse_id(field)?;
                    edits.push((field.as_str(), None));
                }
            }
        }
        let file = self.file_name(target);
        let layer = target.layer();
        self.write(target, writer, id, None, |document, lower| {
            let below = lower.iter().find(|action| action.id == id);
            let index = match (entry::find(document, id), below) {
                (Some(index), _) => index,
                (None, Some(_)) => {
                    let mut table = Table::new();
                    table["id"] = toml_edit::value(id);
                    entry::append(document, table);
                    entry::find(document, id).expect("just appended")
                }
                (None, None) => {
                    return Err(WriteError::Refused(format!(
                        "No action \"{id}\" in {file} or the layers below it"
                    )));
                }
            };
            let table = entry::get_mut(document, index);
            for (field, value) in &edits {
                match value {
                    Some(value) => table[field] = Item::Value(value.clone()),
                    None => {
                        table.remove(field);
                    }
                }
            }
            if let Some(below) = below {
                for (field, value) in &edits {
                    if value.is_some() && same_as_below(table, field, below, layer, lower) {
                        table.remove(field);
                    }
                }
                if table.iter().all(|(key, _)| key == "id") {
                    entry::remove(document, index);
                }
            }
            Ok(())
        })
    }

    /// Removes the action's entry from the target file. On an override, the
    /// action falls back to the layer underneath. A built-in has no entry to
    /// remove: refused, with a hint to set `enabled = false`.
    pub fn remove(&self, target: &Target, writer: Writer, id: &str) -> Result<Written, WriteError> {
        let file = self.file_name(target);
        self.write(
            target,
            writer,
            id,
            None,
            |document, lower| match entry::find(document, id) {
                Some(index) => {
                    entry::remove(document, index);
                    Ok(())
                }
                None if lower
                    .iter()
                    .any(|action| action.id == id && action.layer == Layer::BuiltIn) =>
                {
                    Err(WriteError::Refused(format!(
                        "action \"{id}\" is built in and can't be removed; \
                         set enabled = false to switch it off"
                    )))
                }
                None => Err(WriteError::Refused(format!(
                    "action \"{id}\" is not in {file}"
                ))),
            },
        )
    }

    /// Checks the editor's fields as `target` would load them (spec §33.2);
    /// `existing` is every effective action, for the override warning.
    pub fn check_editor_fields(
        &self,
        target: &Target,
        fields: &EditorFields,
        is_new: bool,
        existing: &[Action],
    ) -> EditorCheck {
        check_editor_fields(
            fields,
            target.layer(),
            &self.lower(target),
            existing,
            is_new,
        )
    }

    /// The action `fields` would save as in `target`, without saving it: what
    /// the editor's Test runs. The error is the fields' first problem.
    pub fn action_from_fields(
        &self,
        target: &Target,
        fields: &EditorFields,
    ) -> Result<Action, String> {
        let lower = self.lower(target);
        let layer = target.layer();
        let check = check_editor_fields(fields, layer, &lower, &[], true);
        if let Some(error) = check.errors.values().next() {
            return Err(error.clone());
        }
        let file = parse_layer("<form>", &fields_block(fields), layer, &lower)
            .map_err(|error| error.to_string())?;
        let entry = file.actions.first().ok_or("The form has no action")?;
        Ok(
            match lower.into_iter().find(|action| action.id == fields.id) {
                Some(mut below) => {
                    below.apply(entry, layer);
                    below
                }
                None => Action::new(entry, layer),
            },
        )
    }

    /// The editor's Disable (spec §33.4): `enabled = false` in `target`,
    /// an override for an action from a lower layer.
    pub fn disable(&self, target: &Target, id: &str) -> Result<Written, WriteError> {
        self.update(
            target,
            Writer::Editor,
            id,
            &[FieldChange::Set {
                field: "enabled".to_owned(),
                value: "false".to_owned(),
            }],
        )
    }

    /// Reset to built-in (spec §33.2): removes the built-in's override from
    /// the user file.
    pub fn reset_to_built_in(&self, id: &str) -> Result<Written, WriteError> {
        self.remove(&Target::User, Writer::Editor, id)
    }

    /// Saves the action editor's fields (spec §33.2) with writer `form`: a new
    /// action is added as one block; an edit updates the fields that differ
    /// from the action as the target sees it.
    pub fn save_editor_fields(
        &self,
        target: &Target,
        fields: &EditorFields,
        is_new: bool,
    ) -> Result<Written, WriteError> {
        if is_new {
            return self.add(target, Writer::Editor, &fields_block(fields));
        }
        let Some(action) = self.effective(target, &fields.id) else {
            return self.add(target, Writer::Editor, &fields_block(fields));
        };
        self.update(
            target,
            Writer::Editor,
            &fields.id,
            &fields_changes(&action, fields),
        )
    }

    /// Saves the editor's fields like `save_editor_fields`, then reviews only
    /// the unreviewed config changes in `review_ids`: the ones captured when
    /// the editor opened.
    pub fn save_editor_fields_with_reviews(
        &self,
        target: &Target,
        fields: &EditorFields,
        is_new: bool,
        repo_path: Option<&std::path::Path>,
        review_ids: &[String],
    ) -> Result<Written, WriteError> {
        let unreviewed = self.unreviewed_changes(repo_path);
        let written = self.save_editor_fields(target, fields, is_new)?;
        for change in unreviewed {
            if change.action == fields.id && review_ids.contains(&change.id) {
                self.review_config_change(change)?;
            }
        }
        Ok(written)
    }

    /// The target file's `[[action]]` entries as TOML, comments kept.
    pub fn export(&self, target: &Target) -> Result<String, WriteError> {
        let document = self.read_document(target)?;
        let blocks: Vec<String> = entry::tables(&document)
            .map(|tables| tables.iter().map(entry::block).collect())
            .unwrap_or_default();
        Ok(blocks.join("\n"))
    }

    /// Adds or updates every `[[action]]` in `text`, one config change each,
    /// stopping at the first refusal. Returns what was written, and the
    /// refusal if there was one.
    pub fn import(
        &self,
        target: &Target,
        writer: Writer,
        text: &str,
    ) -> (Vec<Written>, Option<WriteError>) {
        let mut written = Vec::new();
        let document: DocumentMut = match text.parse() {
            Ok(document) => document,
            Err(error) => {
                let error: toml_edit::TomlError = error;
                let offset = error.span().map_or(0, |span| span.start);
                let text =
                    crate::error::ConfigError::parse("<input>", text, offset, error.message());
                return (written, Some(WriteError::BadInput(text.to_string())));
            }
        };
        if document.iter().any(|(key, _)| key != "action") || entry::tables(&document).is_none() {
            return (
                written,
                Some(WriteError::BadInput(
                    "expected [[action]] blocks and nothing else".to_owned(),
                )),
            );
        }
        let existing = match self.read_document(target) {
            Ok(document) => document,
            Err(error) => return (written, Some(error)),
        };
        for table in entry::tables(&document).into_iter().flatten() {
            let result = match entry::id_of(table) {
                Some(id) if entry::find(&existing, id).is_some() => {
                    let changes: Vec<FieldChange> = table
                        .iter()
                        .filter(|(key, _)| *key != "id")
                        .map(|(key, item)| FieldChange::Set {
                            field: key.to_owned(),
                            value: match item.as_value() {
                                Some(value) => {
                                    let mut value = value.clone();
                                    value.decor_mut().clear();
                                    value.to_string()
                                }
                                None => item.to_string(),
                            },
                        })
                        .collect();
                    self.update(target, writer, id, &changes)
                }
                _ => self.add(target, writer, &entry::block(table)),
            };
            match result {
                Ok(done) => written.push(done),
                Err(error) => return (written, Some(error)),
            }
        }
        (written, None)
    }

    /// The config change history, newest first; only `action`'s with one.
    pub fn changes(&self, action: Option<&str>) -> Vec<ConfigChange> {
        changes::list(&self.changes_folder())
            .into_iter()
            .filter(|change| action.is_none_or(|action| change.action == action))
            .collect()
    }

    /// The action's config changes for the editor's History (spec §33.3),
    /// newest first: each with the fields it changed, and whether Undo
    /// works on it (its file's newest change to the action, not a review).
    pub fn history(&self, action: &str) -> Vec<ConfigChangeView> {
        Self::change_views(self.changes(Some(action)))
    }

    pub fn history_in(
        &self,
        action: &str,
        repo_path: Option<&std::path::Path>,
    ) -> Vec<ConfigChangeView> {
        let repo_file = repo_path.map(|path| display_name(path, Layer::Repo));
        Self::change_views(
            self.changes(Some(action))
                .into_iter()
                .filter(|change| {
                    change.file == USER_FILE || repo_file.as_deref() == Some(&change.file)
                })
                .collect(),
        )
    }

    fn change_views(changes: Vec<ConfigChange>) -> Vec<ConfigChangeView> {
        let undone: BTreeSet<_> = changes
            .iter()
            .filter_map(|change| change.undoes.as_deref())
            .collect();
        changes
            .iter()
            .map(|change| ConfigChangeView {
                fields: field_diffs(&change.before, &change.after),
                undoable: change.writer != Writer::Review
                    && change.undoes.is_none()
                    && !undone.contains(change.id.as_str())
                    && !changes.iter().any(|other| {
                        other.id > change.id
                            && other.file == change.file
                            && other.writer != Writer::Review
                            && other.undoes.is_none()
                            && !undone.contains(other.id.as_str())
                    }),
                change: change.clone(),
            })
            .collect()
    }

    /// Whether the action's latest config change came over MCP (spec §32.2).
    pub fn unreviewed(&self, action: &str) -> bool {
        self.changes(Some(action))
            .first()
            .is_some_and(|change| change.writer == Writer::Mcp)
    }

    /// The ids of every unreviewed action, from one read of the history.
    pub fn unreviewed_actions(&self) -> BTreeSet<String> {
        let mut seen = BTreeSet::new();
        let mut unreviewed = BTreeSet::new();
        for change in self.changes(None) {
            if seen.insert(change.action.clone()) && change.writer == Writer::Mcp {
                unreviewed.insert(change.action);
            }
        }
        unreviewed
    }

    /// Clears the action's unreviewed mark by recording a `review` change
    /// whose entry is the same before and after, in the file of the agent's
    /// change; the config is not touched. `None` when it was not unreviewed.
    pub fn review(&self, action: &str) -> Result<Option<ConfigChange>, WriteError> {
        let Some(latest) = self
            .changes(Some(action))
            .into_iter()
            .next()
            .filter(|change| change.writer == Writer::Mcp)
        else {
            return Ok(None);
        };
        self.record_review(latest).map(Some)
    }

    fn record_review(&self, latest: ConfigChange) -> Result<ConfigChange, WriteError> {
        let change = changes::record(
            &self.changes_folder(),
            ConfigChange {
                id: String::new(),
                time: String::new(),
                writer: Writer::Review,
                before: latest.after.clone(),
                undoes: None,
                reviews: Some(latest.id.clone()),
                pending_hash: None,
                ..latest
            },
        )
        .map_err(|error| WriteError::Refused(format!("Review not recorded: {error}")))?;
        Ok(change)
    }

    /// The agent changes that make actions unreviewed (spec §32.2), at most
    /// one per action: its latest config change across the user file and
    /// the repo file at `repo_path`, when that came over MCP and no review
    /// confirmed it. Reviews themselves are not an action's latest change.
    pub fn unreviewed_changes(&self, repo_path: Option<&std::path::Path>) -> Vec<ConfigChange> {
        let repo_file = repo_path.map(|path| display_name(path, Layer::Repo));
        let mut seen = BTreeSet::new();
        let mut reviewed = BTreeSet::new();
        let mut pending = Vec::new();
        for change in self.changes(None) {
            if change.file != USER_FILE && repo_file.as_deref() != Some(&change.file) {
                continue;
            }
            if let Some(reviewed_id) = change.reviews {
                reviewed.insert(reviewed_id);
                continue;
            }
            if seen.insert(change.action.clone())
                && change.writer == Writer::Mcp
                && !reviewed.contains(&change.id)
            {
                pending.push(change);
            }
        }
        pending
    }

    /// Records a `review` of one unreviewed config change (spec §32.2).
    pub fn review_config_change(&self, change: ConfigChange) -> Result<(), WriteError> {
        self.record_review(change).map(|_| ())
    }

    /// Puts the change's action back to its entry before the change (removing
    /// it for a creation) and records the undo as a new change. Refused when
    /// the action has changed since: a newer change to undo first, or an edit
    /// by hand.
    pub fn undo(&self, change_id: &str, writer: Writer) -> Result<Written, WriteError> {
        let all = changes::list(&self.changes_folder());
        let Some(change) = all.iter().find(|change| change.id == change_id).cloned() else {
            return Err(WriteError::Refused(format!(
                "No config change \"{change_id}\""
            )));
        };
        let action = change.action.clone();
        let undone: BTreeSet<_> = all
            .iter()
            .filter_map(|change| change.undoes.as_deref())
            .collect();
        if change.undoes.is_some() || undone.contains(change_id) {
            return Err(WriteError::Refused(format!(
                "Change {change_id} is already undone or records an undo"
            )));
        }
        if change.writer == Writer::Review {
            return Err(WriteError::Refused(format!(
                "change {change_id} is a review of action \"{action}\"; \
                 it changed nothing to undo"
            )));
        }
        // A review changes no entry, so it never stands in the way.
        if let Some(newer) = all.iter().find(|other| {
            other.id > change.id
                && other.file == change.file
                && other.action == action
                && other.writer != Writer::Review
                && other.undoes.is_none()
                && !undone.contains(other.id.as_str())
        }) {
            return Err(WriteError::Refused(format!(
                "action \"{action}\" changed since {}: undo {} first",
                change.id, newer.id
            )));
        }
        let target = if change.file == USER_FILE {
            Target::User
        } else {
            Target::Repo(RepoFile {
                path: PathBuf::from(&change.file),
                trust_key: change.trust_key.clone().unwrap_or_default(),
            })
        };
        let before = if change.before.is_empty() {
            None
        } else {
            Some(entry::parse_block(&change.before).map_err(WriteError::Refused)?)
        };
        let file = self.file_name(&target);
        self.write(&target, writer, &action, Some(&change.id), |document, _| {
            let index = entry::find(document, &action);
            if !entry::same(&entry::text_of(document, &action), &change.after) {
                return Err(WriteError::Refused(format!(
                    "action \"{action}\" in {file} was edited by hand since change {}; \
                     nothing was undone",
                    change.id
                )));
            }
            match (index, before) {
                (Some(index), Some(table)) => entry::replace(document, index, table),
                (Some(index), None) => entry::remove(document, index),
                (None, Some(table)) => entry::append(document, table),
                (None, None) => {}
            }
            Ok(())
        })
    }

    /// The save procedure around `edit`, which gets the document and the
    /// effective actions below the target; then the trust record, the
    /// config change, and the effective action.
    fn write(
        &self,
        target: &Target,
        writer: Writer,
        id: &str,
        undoes: Option<&str>,
        edit: impl FnOnce(&mut DocumentMut, &[Action]) -> Result<(), WriteError>,
    ) -> Result<Written, WriteError> {
        let (path, layer) = (self.path_of(target), target.layer());
        let lower = self.lower(target);
        let prepared = prepare(&path, layer, &lower, |document| {
            let before = entry::text_of(document, id);
            edit(document, &lower)?;
            let after = entry::text_of(document, id);
            Ok::<_, WriteError>((before, after))
        })?;
        // Recover any interrupted write before replacing the config again.
        let _ = changes::list(&self.changes_folder());
        let file = display_name(&path, layer);
        let (before, after) = &prepared.value;
        if prepared.before == prepared.after {
            drop(prepared);
            return Ok(Written {
                action: self.effective(target, id),
                file,
                change: None,
            });
        }

        if let Target::Repo(repo) = target {
            self.keep_trust(repo, &prepared.before, &prepared.after)?;
        }
        let mut change = changes::record(
            &self.changes_folder(),
            ConfigChange {
                id: String::new(),
                time: String::new(),
                writer,
                file: target.change_file(),
                trust_key: target.repo_file().map(|repo| repo.trust_key.clone()),
                action: id.to_owned(),
                before: before.clone(),
                after: after.clone(),
                undoes: undoes.map(str::to_owned),
                reviews: None,
                pending_hash: Some(hash_repo_file(prepared.after.as_bytes())),
            },
        )
        .map_err(|error| {
            WriteError::Refused(format!(
                "{file} was not saved because its config change could not be prepared: {error}"
            ))
        })?;
        if let Err(error) = prepared.write() {
            changes::cancel(&self.changes_folder(), &change);
            return Err(error.into());
        }
        changes::commit(&self.changes_folder(), &change).map_err(|error| {
            WriteError::Refused(format!(
                "{file} was saved, but its history is pending: {error}"
            ))
        })?;
        change.pending_hash = None;
        drop(prepared);
        Ok(Written {
            action: self.effective(target, id),
            file,
            change: Some(change),
        })
    }

    /// A write to a trusted repo file trusts its new content too, before the
    /// file changes on disk, so a watching window never sees it untrusted.
    fn keep_trust(&self, repo: &RepoFile, before: &str, after: &str) -> Result<(), WriteError> {
        if before.is_empty() {
            return Ok(());
        }
        let (old, new) = (
            hash_repo_file(before.as_bytes()),
            hash_repo_file(after.as_bytes()),
        );
        let state = self.state_file();
        if load_trust_history(&state, &repo.trust_key).trust_of(&old) != Trust::Trusted {
            return Ok(());
        }
        update_trust_history(&state, &repo.trust_key, |history| {
            if history.trust_of(&old) == Trust::Trusted {
                history.trust(&new, after);
            }
        })
        .map_err(|error| WriteError::Refused(format!("Trust record not saved: {error}")))?;
        Ok(())
    }

    /// The effective actions of the layers below the target: the built-ins
    /// for the user file; the built-ins and the user file for a repo file.
    fn lower(&self, target: &Target) -> Vec<Action> {
        match target {
            Target::User => builtins(),
            Target::Repo(_) => self.config_set(None).layered(),
        }
    }

    /// The user file and, for a repo target, its repo file with the trust
    /// app state gives it.
    fn config_set(&self, repo: Option<&RepoFile>) -> ConfigSet {
        let mut set = ConfigSet::new();
        let user = self.user_file();
        let _ = set.load_user(&user.display().to_string(), read(&user).as_deref());
        if let Some(repo) = repo {
            let text = read(&repo.path);
            let trust = text.as_deref().map_or(Trust::Untrusted, |text| {
                load_trust_history(&self.state_file(), &repo.trust_key)
                    .trust_of(&hash_repo_file(text.as_bytes()))
            });
            let name = display_name(&repo.path, Layer::Repo);
            let _ = set.load_repo(&name, text.as_deref(), trust);
        }
        set
    }

    fn effective(&self, target: &Target, id: &str) -> Option<Action> {
        self.config_set(target.repo_file())
            .actions()
            .into_iter()
            .find(|action| action.id == id)
    }

    fn file_name(&self, target: &Target) -> String {
        display_name(&self.path_of(target), target.layer())
    }

    fn path_of(&self, target: &Target) -> PathBuf {
        target.path(self.user_file())
    }

    fn read_document(&self, target: &Target) -> Result<DocumentMut, WriteError> {
        let path = self.path_of(target);
        let text = read(&path).unwrap_or_default();
        text.parse().map_err(|error: toml_edit::TomlError| {
            let name = display_name(&path, target.layer());
            let offset = error.span().map_or(0, |span| span.start);
            WriteError::Refused(
                crate::error::ConfigError::parse(&name, &text, offset, error.message()).to_string(),
            )
        })
    }
}

fn refuse_id(field: &str) -> Result<(), WriteError> {
    if field == "id" {
        return Err(WriteError::Refused(
            "id: an action's id never changes".to_owned(),
        ));
    }
    Ok(())
}

/// Whether the override's `field` gives the action the value it already has
/// from the layers below.
fn same_as_below(
    table: &Table,
    field: &str,
    below: &Action,
    layer: Layer,
    lower: &[Action],
) -> bool {
    let Some(item) = table.get(field) else {
        return false;
    };
    let mut alone = Table::new();
    alone["id"] = toml_edit::value(below.id.as_str());
    alone[field] = item.clone();
    let text = entry::block(&alone);
    let Ok(file) = parse_layer("<check>", &text, layer, lower) else {
        return false;
    };
    let Some(entry) = file.actions.first() else {
        return false;
    };
    let mut changed = below.clone();
    changed.apply(entry, layer);
    same_fields(&changed, below)
}

/// The config fields of two actions are equal.
fn same_fields(a: &Action, b: &Action) -> bool {
    a.label == b.label
        && a.description == b.description
        && a.command == b.command
        && a.places == b.places
        && a.multi == b.multi
        && a.inputs == b.inputs
        && a.confirm == b.confirm
        && a.icon == b.icon
        && a.layout == b.layout
        && a.shortcut == b.shortcut
        && a.enabled == b.enabled
        && a.output == b.output
        && a.timeout == b.timeout
        && a.ai == b.ai
        && a.detach == b.detach
}

/// The file's text; `None` when it doesn't exist or can't be read, which the
/// save procedure then reports itself.
fn read(path: &Path) -> Option<String> {
    fs::read_to_string(path).ok()
}
