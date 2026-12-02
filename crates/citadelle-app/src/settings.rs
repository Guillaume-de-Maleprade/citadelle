//! The `[settings]` writes (spec §27). Each saves to the user file; the
//! watcher brings the change back.

use citadelle_core::{GraphGlow, GraphWidth, Theme, TimeFormat};
use tauri::State;

use crate::blocking;
use crate::config::Config;

/// Saves `[settings] theme` (spec §13.5, §27); the watcher brings the change back.
#[tauri::command]
pub async fn set_theme(theme: String, config: State<'_, Config>) -> Result<(), String> {
    let theme = Theme::from_name(&theme).ok_or_else(|| format!("Unknown theme \"{theme}\""))?;
    let config = config.inner().clone();
    blocking(move || config.save_theme(theme)).await
}

/// Saves `[settings] time_format` (spec §27); the watcher brings the change back.
#[tauri::command]
pub async fn set_time_format(format: String, config: State<'_, Config>) -> Result<(), String> {
    let format = TimeFormat::from_name(&format)
        .ok_or_else(|| format!("Unknown time format \"{format}\""))?;
    let config = config.inner().clone();
    blocking(move || config.save_time_format(format)).await
}

/// Saves `[settings] graph` (spec §27); the watcher brings the change back.
#[tauri::command]
pub async fn set_graph(enabled: bool, config: State<'_, Config>) -> Result<(), String> {
    let config = config.inner().clone();
    blocking(move || config.save_graph(enabled)).await
}

/// Saves `[settings] branch_tree_per_repo` (spec §27); the watcher brings the change back.
#[tauri::command]
pub async fn set_branch_tree_per_repo(
    enabled: bool,
    config: State<'_, Config>,
) -> Result<(), String> {
    let config = config.inner().clone();
    blocking(move || config.save_branch_tree_per_repo(enabled)).await
}

/// Saves `[settings] group_worktree_tabs` (#173); the watcher brings the change back.
#[tauri::command]
pub async fn set_group_worktree_tabs(
    enabled: bool,
    config: State<'_, Config>,
) -> Result<(), String> {
    let config = config.inner().clone();
    blocking(move || config.save_group_worktree_tabs(enabled)).await
}

/// Saves `[settings] collapse_merges` (spec §27); the watcher brings the change back.
#[tauri::command]
pub async fn set_collapse_merges(enabled: bool, config: State<'_, Config>) -> Result<(), String> {
    let config = config.inner().clone();
    blocking(move || config.save_collapse_merges(enabled)).await
}

/// Saves `[settings] graph_width` (spec §27); the watcher brings the change back.
#[tauri::command]
pub async fn set_graph_width(width: String, config: State<'_, Config>) -> Result<(), String> {
    let width =
        GraphWidth::from_name(&width).ok_or_else(|| format!("Unknown graph width \"{width}\""))?;
    let config = config.inner().clone();
    blocking(move || config.save_graph_width(width)).await
}

/// Saves `[settings] graph_glow` (spec §27); the watcher brings the change back.
#[tauri::command]
pub async fn set_graph_glow(glow: String, config: State<'_, Config>) -> Result<(), String> {
    let glow =
        GraphGlow::from_name(&glow).ok_or_else(|| format!("Unknown graph glow \"{glow}\""))?;
    let config = config.inner().clone();
    blocking(move || config.save_graph_glow(glow)).await
}

#[tauri::command]
pub async fn set_ai_actions(enabled: bool, config: State<'_, Config>) -> Result<(), String> {
    let config = config.inner().clone();
    blocking(move || config.save_ai_actions(enabled)).await
}
