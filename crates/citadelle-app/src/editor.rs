//! The action editor's commands (spec §33): its live check and preview,
//! Save, Disable, Remove, Reset to built-in, and the History with Undo. Every write
//! goes through the core config store with writer `form`; the config
//! watcher brings the new config back.

use citadelle_core::{
    Action, ConfigChangeView, Context, EditorCheck, EditorFields, InputValue, Preview, Selection,
    Writer, fill_inputs, preview,
};
use serde::Serialize;
use std::collections::BTreeMap;
use tauri::State;

use crate::config::Config;
use crate::{OpenRepo, blocking};

/// What the editor shows about its fields as they are typed.
#[derive(Debug, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct EditorView {
    #[serde(flatten)]
    pub check: EditorCheck,
    /// The command for the selection the editor opened on; `None` without
    /// an open repo.
    pub preview: Option<Preview>,
}

/// The action a Test runs: the fields as they would save to the file Save to
/// picks (the repo file when `to_repo`), or why it can't.
pub fn draft_action(
    config: &Config,
    fields: &EditorFields,
    to_repo: bool,
) -> Result<Action, String> {
    config
        .store()
        .action_from_fields(&config.target(to_repo)?, fields)
}

#[tauri::command]
pub async fn editor_view(
    fields: EditorFields,
    is_new: bool,
    to_repo: bool,
    selection: Selection,
    open: State<'_, OpenRepo>,
    config: State<'_, Config>,
) -> Result<EditorView, String> {
    let repo = open.get().ok();
    let config = config.inner().clone();
    blocking(move || {
        let target = config.target(to_repo)?;
        let existing = config.view().actions;
        let check = config
            .store()
            .check_editor_fields(&target, &fields, is_new, &existing);
        let preview = repo.map(|repo| {
            let head = repo.head().ok().flatten();
            // Inputs take their defaults; fields that don't load yet
            // preview their command as typed.
            let (command, multi, inputs) = match config.store().action_from_fields(&target, &fields)
            {
                Ok(action) => (
                    action.command,
                    action.multi,
                    fill_inputs(&action.inputs, &BTreeMap::<String, InputValue>::new()),
                ),
                Err(_) => (fields.command.clone(), fields.multi, Vec::new()),
            };
            preview(
                &command,
                multi,
                &Context {
                    repo: &repo.root,
                    head: head.as_deref(),
                    selection: &selection,
                    inputs: &inputs,
                },
            )
        });
        Ok(EditorView { check, preview })
    })
    .await
}

#[tauri::command]
pub async fn save_editor_fields(
    fields: EditorFields,
    is_new: bool,
    to_repo: bool,
    unreviewed_changes: Vec<String>,
    config: State<'_, Config>,
) -> Result<(), String> {
    let config = config.inner().clone();
    blocking(move || {
        let target = config.target(to_repo)?;
        config
            .store()
            .save_editor_fields_with_reviews(
                &target,
                &fields,
                is_new,
                config.repo_path().as_deref(),
                &unreviewed_changes,
            )
            .map_err(|error| error.to_string())?;
        Ok(())
    })
    .await
}

#[tauri::command]
pub async fn disable_action(id: String, config: State<'_, Config>) -> Result<(), String> {
    let config = config.inner().clone();
    blocking(move || {
        let target = config.target_of(&id)?;
        config
            .store()
            .disable(&target, &id)
            .map_err(|error| error.to_string())?;
        Ok(())
    })
    .await
}

/// Removes action `id` from the file that holds it, with writer `form`
/// (spec §33.4). A built-in with no entry is refused.
pub fn remove_action_in(config: &Config, id: &str) -> Result<(), String> {
    let target = config.target_of(id)?;
    config
        .store()
        .remove(&target, Writer::Editor, id)
        .map(|_| ())
        .map_err(|error| error.to_string())
}

#[tauri::command]
pub async fn remove_action(id: String, config: State<'_, Config>) -> Result<(), String> {
    let config = config.inner().clone();
    blocking(move || remove_action_in(&config, &id)).await
}

#[tauri::command]
pub async fn reset_action(id: String, config: State<'_, Config>) -> Result<(), String> {
    let config = config.inner().clone();
    blocking(move || {
        config
            .store()
            .reset_to_built_in(&id)
            .map_err(|error| error.to_string())?;
        Ok(())
    })
    .await
}

#[tauri::command]
pub async fn action_history(
    id: String,
    config: State<'_, Config>,
) -> Result<Vec<ConfigChangeView>, String> {
    let config = config.inner().clone();
    blocking(move || Ok(config.action_history(&id))).await
}

#[tauri::command]
pub async fn undo_change(change_id: String, config: State<'_, Config>) -> Result<(), String> {
    let config = config.inner().clone();
    blocking(move || {
        config
            .store()
            .undo(&change_id, Writer::Editor)
            .map_err(|error| error.to_string())?;
        Ok(())
    })
    .await
}
