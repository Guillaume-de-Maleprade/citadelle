//! The action editor's commands (spec §33): its live check and preview,
//! Save, Disable, Reset to built-in, and the History with Undo. Every write
//! goes through the core config store with writer `form`; the config
//! watcher brings the new config back.

use citadelle_core::{
    Action, ActionForm, Context, FormCheck, HistoryEntry, InputValue, Preview, Selection, Writer,
    fill_inputs, preview,
};
use serde::Serialize;
use std::collections::BTreeMap;
use tauri::{AppHandle, State};

use crate::config::Config;
use crate::{OpenRepo, blocking};

/// What the editor shows about its form as it is typed.
#[derive(Debug, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct FormView {
    #[serde(flatten)]
    pub check: FormCheck,
    /// The command for the selection the editor opened on; `None` without
    /// an open repo.
    pub preview: Option<Preview>,
}

/// The action a Test runs: the form as it would save, or why it can't.
pub fn draft_action(config: &Config, form: &ActionForm) -> Result<Action, String> {
    config.store().form_action(&config.target(false)?, form)
}

#[tauri::command]
pub async fn action_form_view(
    form: ActionForm,
    is_new: bool,
    to_repo: bool,
    selection: Selection,
    open: State<'_, OpenRepo>,
    config: State<'_, Config>,
) -> Result<FormView, String> {
    let repo = open.get().ok();
    let config = config.inner().clone();
    blocking(move || {
        let target = config.target(to_repo)?;
        let existing = config.view().actions;
        let check = config.store().check_form(&target, &form, is_new, &existing);
        let preview = repo.map(|repo| {
            let head = repo.head().ok().flatten();
            // Inputs take their defaults; a form that doesn't load yet
            // previews its command as typed.
            let (command, multi, inputs) = match config.store().form_action(&target, &form) {
                Ok(action) => (
                    action.command,
                    action.multi,
                    fill_inputs(&action.inputs, &BTreeMap::<String, InputValue>::new()),
                ),
                Err(_) => (form.command.clone(), form.multi, Vec::new()),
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
        Ok(FormView { check, preview })
    })
    .await
}

#[tauri::command]
pub async fn save_action_form(
    form: ActionForm,
    is_new: bool,
    to_repo: bool,
    review_revisions: Vec<String>,
    app: AppHandle,
    config: State<'_, Config>,
) -> Result<(), String> {
    let config = config.inner().clone();
    blocking(move || {
        let target = config.target(to_repo)?;
        config
            .store()
            .save_form_with_reviews(
                &target,
                &form,
                is_new,
                config.repo_path().as_deref(),
                &review_revisions,
            )
            .map_err(|error| error.to_string())?;
        config.emit_view(&app);
        Ok(())
    })
    .await
}

#[tauri::command]
pub async fn disable_action(
    id: String,
    app: AppHandle,
    config: State<'_, Config>,
) -> Result<(), String> {
    let config = config.inner().clone();
    blocking(move || {
        let target = config.target_of(&id)?;
        config
            .store()
            .disable(&target, &id)
            .map_err(|error| error.to_string())?;
        config.emit_view(&app);
        Ok(())
    })
    .await
}

#[tauri::command]
pub async fn reset_action(
    id: String,
    app: AppHandle,
    config: State<'_, Config>,
) -> Result<(), String> {
    let config = config.inner().clone();
    blocking(move || {
        config
            .store()
            .reset_to_built_in(&id)
            .map_err(|error| error.to_string())?;
        config.emit_view(&app);
        Ok(())
    })
    .await
}

#[tauri::command]
pub async fn action_history(
    id: String,
    config: State<'_, Config>,
) -> Result<Vec<HistoryEntry>, String> {
    let config = config.inner().clone();
    blocking(move || Ok(config.action_history(&id))).await
}

#[tauri::command]
pub async fn undo_change(
    change_id: String,
    app: AppHandle,
    config: State<'_, Config>,
) -> Result<(), String> {
    let config = config.inner().clone();
    blocking(move || {
        config
            .store()
            .undo(&change_id, Writer::Form)
            .map_err(|error| error.to_string())?;
        config.emit_view(&app);
        Ok(())
    })
    .await
}
