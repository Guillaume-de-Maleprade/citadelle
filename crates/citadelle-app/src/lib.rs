//! The Citadelle window: the Tauri commands the Angular frontend calls
//! (spec §2). Each command's TypeScript twin lives in `app/src/app/commands`.

mod command_line;
mod config;
mod editor;
mod files;
mod launch;
mod locale;
mod runs;
mod snippets;
mod watcher;
mod window;

use std::sync::{Arc, Mutex};

use citadelle_core::{
    Action, EditorFields, GraphWidth, Layout, Place, RecentRepo, Selection, Theme, TimeFormat,
    Trust,
};
use citadelle_git::{
    Commit, CommitDetails, HeadState, HistoryOrder, HistoryScope, HunkPick, Operation,
    OperationStep, Repo, SideChain, WorkingDirChanges, WorkingDirCounts,
};
use config::{Config, ConfigView, ReviewView};
use runs::{InputValues, PlacedAction, RunRequest, RunStarted, Runs};
use snippets::{SnippetCheck, Snippets, SnippetsView};
use tauri::{AppHandle, Emitter, Manager, State};
use watcher::RepoWatch;

#[tauri::command]
async fn branch_tree(open: State<'_, OpenRepo>) -> Result<citadelle_git::BranchTree, String> {
    let repo = open.get()?;
    blocking(move || repo.branch_tree().map_err(|e| e.to_string())).await
}

#[tauri::command]
async fn tree_write(
    action: citadelle_git::TreeWrite,
    name: String,
    open: State<'_, OpenRepo>,
    writes: State<'_, Writes>,
) -> Result<(), String> {
    writes
        .run(&open, move |repo| repo.tree_write(action, &name))
        .await
}

/// `root`'s branch tree state; shown or hidden comes from that repo only
/// with `[settings] branch_tree_per_repo` on (spec §19.1).
#[tauri::command]
async fn load_branch_tree_state(
    root: String,
    config: State<'_, Config>,
) -> Result<citadelle_core::BranchTreeState, String> {
    let per_repo = config.view().settings.branch_tree_per_repo;
    blocking(move || {
        Ok(citadelle_core::load_branch_tree_state(
            &state_path(),
            &root,
            per_repo,
        ))
    })
    .await
}

#[tauri::command]
async fn save_branch_tree_state(
    root: String,
    value: citadelle_core::BranchTreeState,
) -> Result<(), String> {
    blocking(move || {
        citadelle_core::save_branch_tree_state(&state_path(), &root, &value)
            .map_err(|e| e.to_string())
    })
    .await
}

/// History pages hold 500 commits (spec §3).
const HISTORY_PAGE_SIZE: usize = 500;

/// The shown tab's repo, if it has one: the repo every repo command reads
/// and writes (`docs/spec/tabs.md`).
#[derive(Default)]
struct OpenRepo(Mutex<Option<Repo>>);

impl OpenRepo {
    fn get(&self) -> Result<Repo, String> {
        self.0
            .lock()
            .unwrap()
            .clone()
            .ok_or_else(|| "No repo is open".to_owned())
    }
}

/// The app's own repo writes run one at a time, in the order they arrive
/// (spec §3); reads don't wait for them.
#[derive(Default, Clone)]
struct Writes(Arc<Mutex<()>>);

impl Writes {
    /// Runs `write` on the open repo off the main thread, after any write
    /// already running.
    async fn run(
        &self,
        open: &OpenRepo,
        write: impl FnOnce(&Repo) -> Result<(), citadelle_git::GitError> + Send + 'static,
    ) -> Result<(), String> {
        let repo = open.get()?;
        let lock = self.0.clone();
        blocking(move || {
            let _turn = lock.lock().unwrap_or_else(|poisoned| poisoned.into_inner());
            write(&repo).map_err(|error| error.to_string())
        })
        .await
    }
}

/// `state.json`, the app state file (spec §5.1).
fn state_path() -> std::path::PathBuf {
    config::user_folder().join("state.json")
}

/// Runs blocking git work off the main thread.
async fn blocking<T: Send + 'static>(
    work: impl FnOnce() -> Result<T, String> + Send + 'static,
) -> Result<T, String> {
    tauri::async_runtime::spawn_blocking(work)
        .await
        .map_err(|error| error.to_string())?
}

/// The startup git check: the version found, or the message to show.
#[tauri::command]
async fn check_git() -> Result<String, String> {
    blocking(|| citadelle_git::check_git().map(|version| version.to_string())).await
}

/// Opens the repo holding `path` and makes it the open repo.
#[tauri::command]
async fn open_repo(
    path: String,
    app: AppHandle,
    open: State<'_, OpenRepo>,
    config: State<'_, Config>,
    watch: State<'_, RepoWatch>,
) -> Result<Repo, String> {
    let repo =
        blocking(move || Repo::open(path.as_ref()).map_err(|error| error.to_string())).await?;
    *open.0.lock().unwrap() = Some(repo.clone());
    // The opened repo goes first on the recent repos list (spec §11); a
    // failed save only costs the list its update.
    let root = repo.root.clone();
    blocking(move || {
        let _ = citadelle_core::remember_repo(&state_path(), &root);
        Ok(())
    })
    .await?;
    // Its tab keeps it watched (spec §23.1).
    watch.add(&app, &repo);
    // Showing another repo replaces the repo file and its watch (spec §11, §25).
    let config = config.inner().clone();
    let root = repo.root.clone();
    let common_dir = repo.common_dir.clone();
    blocking(move || {
        config.open_repo(&app, root.as_ref(), &common_dir);
        Ok(())
    })
    .await?;
    Ok(repo)
}

/// Locates the repo holding `path` for a tab and watches it, without
/// showing it: a background tab is only marked as changed (`docs/spec/tabs.md`).
#[tauri::command]
async fn watch_repo(
    path: String,
    app: AppHandle,
    watch: State<'_, RepoWatch>,
) -> Result<Repo, String> {
    let repo =
        blocking(move || Repo::open(path.as_ref()).map_err(|error| error.to_string())).await?;
    watch.add(&app, &repo);
    Ok(repo)
}

/// Stops watching the repo at `root`: its tab closed.
#[tauri::command]
fn unwatch_repo(root: String, watch: State<'_, RepoWatch>) {
    watch.remove(&root);
}

/// The shown tab has no repo (an empty or missing tab): no repo is open and
/// no repo file applies. The tabs' watches stay.
#[tauri::command]
async fn close_repo(
    app: AppHandle,
    open: State<'_, OpenRepo>,
    config: State<'_, Config>,
) -> Result<(), String> {
    *open.0.lock().unwrap() = None;
    let config = config.inner().clone();
    blocking(move || {
        config.close_repo(&app);
        Ok(())
    })
    .await
}

/// The tabs saved in app state (`docs/spec/tabs.md`).
#[tauri::command]
async fn load_tabs() -> Result<citadelle_core::SavedTabs, String> {
    blocking(|| Ok(citadelle_core::load_tabs(&state_path()))).await
}

/// Saves the tabs to app state.
#[tauri::command]
async fn save_tabs(tabs: citadelle_core::SavedTabs) -> Result<(), String> {
    blocking(move || {
        citadelle_core::save_tabs(&state_path(), &tabs).map_err(|error| error.to_string())
    })
    .await
}

/// The path the app was started on (`citadelle-app <path>`, spec §28.2),
/// once: the frontend opens it instead of the most recent repo.
#[tauri::command]
fn launch_path(launch: State<'_, launch::LaunchPath>) -> Option<String> {
    launch.0.lock().unwrap().take()
}

/// The recent repos from app state, most recent first, missing ones marked (spec §11).
#[tauri::command]
async fn recent_repos() -> Result<Vec<RecentRepo>, String> {
    blocking(|| Ok(citadelle_core::load_recent_repos(&state_path()))).await
}

/// Takes a repo off the recent repos list (a missing repo's Remove entry).
#[tauri::command]
async fn forget_repo(path: String) -> Result<(), String> {
    blocking(move || {
        citadelle_core::forget_repo(&state_path(), &path).map_err(|error| error.to_string())
    })
    .await
}

/// The open repo's current branch, or the commit a detached HEAD is at (spec §18.1).
#[tauri::command]
async fn head_state(open: State<'_, OpenRepo>) -> Result<HeadState, String> {
    let repo = open.get()?;
    blocking(move || repo.head_state().map_err(|error| error.to_string())).await
}

/// Checks out a local branch with `git switch` (spec §18.1), an app write.
#[tauri::command]
async fn switch_branch(
    branch: String,
    open: State<'_, OpenRepo>,
    writes: State<'_, Writes>,
) -> Result<(), String> {
    writes
        .run(&open, move |repo| repo.switch_branch(&branch))
        .await
}

/// Loads the config at startup and starts watching the user file's folder.
#[tauri::command]
async fn load_config(app: AppHandle, config: State<'_, Config>) -> Result<ConfigView, String> {
    let config = config.inner().clone();
    blocking(move || Ok(config.start(&app))).await
}

/// Saves `[settings] theme` (spec §13.5, §27); the watcher brings the change back.
#[tauri::command]
async fn set_theme(theme: String, config: State<'_, Config>) -> Result<(), String> {
    let theme = match theme.as_str() {
        "dark" => Theme::Dark,
        "light" => Theme::Light,
        other => return Err(format!("Unknown theme \"{other}\"")),
    };
    let config = config.inner().clone();
    blocking(move || config.save_theme(theme)).await
}

/// Saves `[settings] time_format` (spec §27); the watcher brings the change back.
#[tauri::command]
async fn set_time_format(format: String, config: State<'_, Config>) -> Result<(), String> {
    let format = TimeFormat::from_name(&format)
        .ok_or_else(|| format!("Unknown time format \"{format}\""))?;
    let config = config.inner().clone();
    blocking(move || config.save_time_format(format)).await
}

/// Saves `[settings] graph` (spec §27); the watcher brings the change back.
#[tauri::command]
async fn set_graph(enabled: bool, config: State<'_, Config>) -> Result<(), String> {
    let config = config.inner().clone();
    blocking(move || config.save_graph(enabled)).await
}

/// Saves `[settings] branch_tree_per_repo` (spec §27); the watcher brings the change back.
#[tauri::command]
async fn set_branch_tree_per_repo(enabled: bool, config: State<'_, Config>) -> Result<(), String> {
    let config = config.inner().clone();
    blocking(move || config.save_branch_tree_per_repo(enabled)).await
}

/// Saves `[settings] collapse_merges` (spec §27); the watcher brings the change back.
#[tauri::command]
async fn set_collapse_merges(enabled: bool, config: State<'_, Config>) -> Result<(), String> {
    let config = config.inner().clone();
    blocking(move || config.save_collapse_merges(enabled)).await
}

/// Saves `[settings] graph_width` (spec §27); the watcher brings the change back.
#[tauri::command]
async fn set_graph_width(width: String, config: State<'_, Config>) -> Result<(), String> {
    let width =
        GraphWidth::from_name(&width).ok_or_else(|| format!("Unknown graph width \"{width}\""))?;
    let config = config.inner().clone();
    blocking(move || config.save_graph_width(width)).await
}

/// The OS regional format the history dates follow (spec §14).
#[tauri::command]
fn date_locale() -> locale::DateLocale {
    locale::date_locale()
}

#[tauri::command]
async fn set_ai_actions(enabled: bool, config: State<'_, Config>) -> Result<(), String> {
    let config = config.inner().clone();
    blocking(move || config.save_ai_actions(enabled)).await
}

/// Read-only details include actions unavailable from every run entry point.
#[tauri::command]
async fn action_detail(
    id: String,
    selection: Selection,
    open: State<'_, OpenRepo>,
    config: State<'_, Config>,
) -> Result<PlacedAction, String> {
    let action = config
        .view()
        .actions
        .into_iter()
        .find(|action| action.id == id)
        .ok_or_else(|| format!("No action \"{id}\""))?;
    let repo = open.get().ok();
    let config = config.inner().clone();
    blocking(move || {
        let detail = runs::inspect(action, repo.as_ref(), &selection);
        Ok(marked(&config, vec![detail]).remove(0))
    })
    .await
}

#[tauri::command]
async fn open_config_file(
    id: Option<String>,
    config: State<'_, Config>,
    files: State<'_, Arc<files::OpenFiles>>,
) -> Result<(), String> {
    let (path, line) = config.file_target(id.as_deref())?;
    let files = files.inner().clone();
    blocking(move || files.open(&path, line)).await
}

/// Discovers the CSS snippets and loads the enabled ones, for the window to
/// apply (an empty `applied` list under the startup bypass), and watches
/// their folder: later changes come as `snippets-changed`.
#[tauri::command]
async fn load_snippets(
    app: AppHandle,
    snippets: State<'_, Snippets>,
) -> Result<SnippetsView, String> {
    let snippets = snippets.inner().clone();
    blocking(move || Ok(snippets.start(&app))).await
}

/// Enables or disables a snippet; the new view comes back as `snippets-changed`.
#[tauri::command]
async fn set_snippet_enabled(
    name: String,
    enabled: bool,
    app: AppHandle,
    snippets: State<'_, Snippets>,
) -> Result<(), String> {
    let snippets = snippets.inner().clone();
    blocking(move || snippets.set_enabled(&app, &name, enabled)).await
}

/// Settings' Check enabled snippets: per-file diagnostics of the enabled
/// snippets as saved now. Changes nothing.
#[tauri::command]
async fn check_snippets(snippets: State<'_, Snippets>) -> Result<Vec<SnippetCheck>, String> {
    let snippets = snippets.inner().clone();
    blocking(move || Ok(snippets.check())).await
}

/// Puts the snippets in a dragged order; the new view comes back as
/// `snippets-changed`.
#[tauri::command]
async fn set_snippet_order(
    names: Vec<String>,
    app: AppHandle,
    snippets: State<'_, Snippets>,
) -> Result<(), String> {
    let snippets = snippets.inner().clone();
    blocking(move || snippets.set_order(&app, names)).await
}

/// Returns the snippets to alphabetical order; the new view comes back as
/// `snippets-changed`.
#[tauri::command]
async fn reset_snippet_order(app: AppHandle, snippets: State<'_, Snippets>) -> Result<(), String> {
    let snippets = snippets.inner().clone();
    blocking(move || snippets.reset_order(&app)).await
}

/// Suspends or resumes all snippets; the new view comes back as `snippets-changed`.
#[tauri::command]
async fn set_snippets_suspended(
    suspended: bool,
    app: AppHandle,
    snippets: State<'_, Snippets>,
) -> Result<(), String> {
    let snippets = snippets.inner().clone();
    blocking(move || snippets.set_suspended(&app, suspended)).await
}

/// Settings' Open snippets folder.
#[tauri::command]
async fn open_snippets_folder(
    snippets: State<'_, Snippets>,
    files: State<'_, Arc<files::OpenFiles>>,
) -> Result<(), String> {
    let folder = snippets.folder();
    let files = files.inner().clone();
    blocking(move || files.open_folder(&folder)).await
}

/// Opens the WebView developer tools: Settings' Inspect interface, to find
/// the parts and values a CSS snippet targets. Enabled in release builds by
/// the `devtools` feature.
#[tauri::command]
fn open_devtools(window: tauri::WebviewWindow) {
    window.open_devtools();
}

/// Opens the third-party notices the installer ships: Settings' Licenses link (§27).
#[tauri::command]
async fn open_licenses(
    app: AppHandle,
    files: State<'_, Arc<files::OpenFiles>>,
) -> Result<(), String> {
    let path = app
        .path()
        .resource_dir()
        .map_err(|error| error.to_string())?
        .join("THIRD-PARTY-NOTICES.txt");
    let files = files.inner().clone();
    blocking(move || files.open(&path, 1)).await
}

/// One page of the open repo's history in `scope` and `order`, from commit `skip` on.
#[tauri::command]
async fn history_page(
    scope: HistoryScope,
    order: HistoryOrder,
    skip: usize,
    open: State<'_, OpenRepo>,
) -> Result<Vec<Commit>, String> {
    let repo = open.get()?;
    blocking(move || {
        repo.history_page(&scope, order, skip, HISTORY_PAGE_SIZE)
            .map_err(|error| error.to_string())
    })
    .await
}

/// The side chains a merge with these parents shows when it expands (spec §14).
#[tauri::command]
async fn merge_sides(
    parents: Vec<String>,
    open: State<'_, OpenRepo>,
) -> Result<Vec<SideChain>, String> {
    let repo = open.get()?;
    blocking(move || {
        repo.merge_sides(&parents)
            .map_err(|error| error.to_string())
    })
    .await
}

/// The merges to expand, outermost first, so the history list in `scope`
/// shows commit `sha`; `None` when the scope lacks it (spec §14).
#[tauri::command]
async fn hiding_merges(
    scope: HistoryScope,
    sha: String,
    open: State<'_, OpenRepo>,
) -> Result<Option<Vec<String>>, String> {
    let repo = open.get()?;
    blocking(move || {
        repo.hiding_merges(&scope, &sha)
            .map_err(|error| error.to_string())
    })
    .await
}

/// The counts on the open repo's working-directory row.
#[tauri::command]
async fn working_dir_counts(open: State<'_, OpenRepo>) -> Result<WorkingDirCounts, String> {
    let repo = open.get()?;
    blocking(move || repo.working_dir_counts().map_err(|error| error.to_string())).await
}

/// The open repo's fingerprint (spec §23.6): window focus compares it with
/// the one taken when the window lost focus.
#[tauri::command]
async fn repo_fingerprint(open: State<'_, OpenRepo>) -> Result<String, String> {
    let repo = open.get()?;
    blocking(move || repo.fingerprint().map_err(|error| error.to_string())).await
}

/// The `place` actions in place order, each resolved for `selection` or
/// greyed out with its reason (spec §6.5, §20).
#[tauri::command]
async fn place_actions(
    place: Option<Place>,
    selection: Selection,
    open: State<'_, OpenRepo>,
    config: State<'_, Config>,
) -> Result<Vec<PlacedAction>, String> {
    let repo = open.get().ok();
    let actions = config.actions_for(place);
    let config = config.inner().clone();
    blocking(move || {
        Ok(marked(
            &config,
            runs::placed(actions, repo.as_ref(), &selection),
        ))
    })
    .await
}

/// `actions` with their unreviewed marks (spec §32.2).
fn marked(config: &Config, mut actions: Vec<PlacedAction>) -> Vec<PlacedAction> {
    let unreviewed = config.unreviewed_changes();
    let ids = unreviewed
        .iter()
        .map(|change| change.action.clone())
        .collect();
    runs::mark_unreviewed(&mut actions, &ids);
    for placed in &mut actions {
        placed.fingerprint = runs::action_fingerprint(&placed.action, &unreviewed);
    }
    actions
}

/// The `commit-box` actions, each resolved or greyed out with its reason; the
/// window adds "Nothing staged" (spec §17.2).
#[tauri::command]
async fn commit_box_actions(
    open: State<'_, OpenRepo>,
    config: State<'_, Config>,
) -> Result<Vec<PlacedAction>, String> {
    let repo = open.get().ok();
    let actions = config.actions_in(Place::CommitBox);
    let config = config.inner().clone();
    blocking(move || {
        let placed = runs::placed(actions, repo.as_ref(), &Selection::Nothing);
        Ok(marked(&config, placed))
    })
    .await
}

/// The action `id` of `place`, or the error to show. Untrusted repo actions
/// never run. A `draft` is the action editor's fields, run by its Test as it
/// would save to the repo file (`to_repo`) or the user file (spec §33.2).
fn find_action(
    config: &Config,
    place: Option<Place>,
    id: &str,
    draft: Option<&EditorFields>,
    to_repo: bool,
) -> Result<Action, String> {
    if let Some(fields) = draft {
        return editor::draft_action(config, fields, to_repo);
    }
    let action = config
        .actions_for(place)
        .into_iter()
        .find(|action| action.id == id)
        .ok_or_else(|| format!("No action \"{id}\" in this place"))?;
    if action.untrusted {
        return Err(runs::NOT_TRUSTED.to_owned());
    }
    Ok(action)
}

/// The trust review of the open repo's repo file, or `None` when there is
/// nothing to review (spec §8).
#[tauri::command]
async fn repo_file_review(config: State<'_, Config>) -> Result<Option<ReviewView>, String> {
    let config = config.inner().clone();
    blocking(move || Ok(config.review())).await
}

/// Trusts the repo file version `hash`, from the trust review.
#[tauri::command]
async fn trust_repo_file(
    hash: String,
    app: AppHandle,
    config: State<'_, Config>,
) -> Result<(), String> {
    let config = config.inner().clone();
    blocking(move || config.decide_trust(&app, &hash, Trust::Trusted)).await
}

/// Ignores the repo file version `hash`, from the trust review.
#[tauri::command]
async fn ignore_repo_file(
    hash: String,
    app: AppHandle,
    config: State<'_, Config>,
) -> Result<(), String> {
    let config = config.inner().clone();
    blocking(move || config.decide_trust(&app, &hash, Trust::Ignored)).await
}

/// The command the action `id` of `place` would run for `selection` with
/// these input values: the input dialog's live command (spec §6.4).
/// `to_repo` is the draft's Save to choice; it defaults to the user file.
#[tauri::command]
#[allow(clippy::too_many_arguments)] // Tauri takes each argument by name.
async fn resolve_command(
    place: Option<Place>,
    id: String,
    selection: Selection,
    values: InputValues,
    draft: Option<EditorFields>,
    to_repo: Option<bool>,
    open: State<'_, OpenRepo>,
    config: State<'_, Config>,
) -> Result<String, String> {
    let repo = open.get()?;
    let action = find_action(
        &config,
        place,
        &id,
        draft.as_ref(),
        to_repo.unwrap_or(false),
    )?;
    blocking(move || {
        let head = repo.head().map_err(|error| error.to_string())?;
        runs::resolve_action(&action, &repo, head.as_deref(), &selection, &values)
    })
    .await
}

/// Starts the action `id` of `place` on the open repo as run `run_id`, its
/// inputs filled from `values`; its output and end arrive as `run-output`
/// and `run-ended` events (spec §9). A `draft` is the action editor's Test,
/// run as it would save (`to_repo`: the repo file; else the user file).
#[tauri::command]
#[allow(clippy::too_many_arguments)] // Tauri takes each argument by name.
async fn start_run(
    run_id: u32,
    place: Option<Place>,
    id: String,
    selection: Selection,
    values: InputValues,
    draft: Option<EditorFields>,
    to_repo: Option<bool>,
    expected_command: String,
    confirmed: bool,
    expected_fingerprint: Option<String>,
    app: AppHandle,
    open: State<'_, OpenRepo>,
    config: State<'_, Config>,
    runs: State<'_, Runs>,
) -> Result<RunStarted, String> {
    let request = RunRequest {
        run_id,
        selection,
        values,
        expected_command,
    };
    let checks = RunChecks {
        place,
        id,
        draft,
        to_repo: to_repo.unwrap_or(false),
        confirmed,
        expected_fingerprint,
    };
    let repo = open.get()?;
    let (action, reviews) = run_checks(&config, checks)?;
    let runs = runs.inner().clone();
    let config = config.inner().clone();
    blocking(move || {
        let started = runs.start(&app, &action, repo, &request)?;
        // The watcher brings the cleared mark back (spec §2).
        for change in reviews {
            if let Err(error) = config.store().review_config_change(change) {
                eprintln!("Unreviewed mark not cleared: {error}");
            }
        }
        Ok(started)
    })
    .await
}

/// Which action a run is for and what the window showed of it.
struct RunChecks {
    place: Option<Place>,
    id: String,
    draft: Option<EditorFields>,
    to_repo: bool,
    confirmed: bool,
    /// The action's fingerprint when its dialog opened; a run of a changed
    /// action is refused.
    expected_fingerprint: Option<String>,
}

/// The action to run and the agent changes the run reviews: every one
/// behind its unreviewed mark, since a marked action only runs from the
/// confirm dialog (spec §32.2). Refused when the action changed since the
/// window showed it, or needs a confirmation it didn't get.
fn run_checks(
    config: &Config,
    checks: RunChecks,
) -> Result<(Action, Vec<citadelle_core::ConfigChange>), String> {
    const CONFIRM: &str = "This action requires confirmation. Reopen it and try again.";
    if let Some(fields) = checks.draft.as_ref() {
        let action = editor::draft_action(config, fields, checks.to_repo)?;
        if !checks.confirmed && action.confirm.is_some() {
            return Err(CONFIRM.to_owned());
        }
        return Ok((action, Vec::new()));
    }
    let snapshot = config.run_action(checks.place, &checks.id)?;
    let fingerprint = runs::action_fingerprint(&snapshot.action, &snapshot.unreviewed);
    if checks.expected_fingerprint.as_deref() != Some(fingerprint.as_str()) {
        return Err("The action changed. Reopen it and try again.".to_owned());
    }
    if !checks.confirmed && (snapshot.action.confirm.is_some() || !snapshot.unreviewed.is_empty()) {
        return Err(CONFIRM.to_owned());
    }
    Ok((snapshot.action, snapshot.unreviewed))
}

/// The open repo's local branches, for a `branch` input (spec §6.4).
#[tauri::command]
async fn local_branches(open: State<'_, OpenRepo>) -> Result<Vec<String>, String> {
    let repo = open.get()?;
    blocking(move || repo.local_branches().map_err(|error| error.to_string())).await
}

/// The open repo's operation in progress, if any (spec §24.1).
#[tauri::command]
async fn operation(open: State<'_, OpenRepo>) -> Result<Option<Operation>, String> {
    let repo = open.get()?;
    blocking(move || repo.operation().map_err(|error| error.to_string())).await
}

/// Starts Continue, Abort or Skip of the operation in progress as run
/// `run_id` (spec §24.3); Continue commits with `message` when a commit is pending.
#[tauri::command]
async fn start_operation_run(
    run_id: u32,
    step: OperationStep,
    message: String,
    app: AppHandle,
    open: State<'_, OpenRepo>,
    runs: State<'_, Runs>,
) -> Result<RunStarted, String> {
    let repo = open.get()?;
    let runs = runs.inner().clone();
    blocking(move || runs.start_operation(&app, run_id, step, &message, repo)).await
}

/// Mark resolved on a conflicted file (spec §24.4).
#[tauri::command]
async fn mark_resolved(
    path: String,
    open: State<'_, OpenRepo>,
    writes: State<'_, Writes>,
) -> Result<(), String> {
    writes
        .run(&open, move |repo| repo.mark_resolved(&path))
        .await
}

/// Opens a working-tree file in its default app, as `builtin.open-file`
/// does (spec §24.4).
#[tauri::command]
async fn open_file(path: String, open: State<'_, OpenRepo>) -> Result<(), String> {
    let repo = open.get()?;
    blocking(move || {
        let root = std::path::Path::new(&repo.root);
        let full = root.join(&path);
        #[cfg(windows)]
        let mut command = {
            // Explorer opens the file's registered app without interpreting
            // shell metacharacters in its path.
            let mut command = citadelle_git::process::command("explorer.exe", root);
            command.arg(&full);
            command
        };
        #[cfg(not(windows))]
        let mut command = {
            let mut command = citadelle_git::process::command("xdg-open", root);
            command.arg(&full);
            command
        };
        command.spawn().map(drop).map_err(|error| error.to_string())
    })
    .await
}

/// Kills the run going in the repo at `root` (spec §9.2, the second Cancel
/// click; closing its tab).
#[tauri::command]
fn cancel_run(root: String, runs: State<'_, Runs>) {
    runs.cancel(&root);
}

/// Removes the open repo's leftover `index.lock` (spec §9.2).
#[tauri::command]
async fn remove_index_lock(open: State<'_, OpenRepo>) -> Result<(), String> {
    let repo = open.get()?;
    blocking(move || repo.remove_index_lock().map_err(|error| error.to_string())).await
}

/// One commit of the open repo: its header and its file diffs.
#[tauri::command]
async fn commit_details(sha: String, open: State<'_, OpenRepo>) -> Result<CommitDetails, String> {
    let repo = open.get()?;
    blocking(move || repo.commit_details(&sha).map_err(|error| error.to_string())).await
}

/// Both zones of the open repo's changes pane (spec §16.1).
#[tauri::command]
async fn working_dir_changes(open: State<'_, OpenRepo>) -> Result<WorkingDirChanges, String> {
    let repo = open.get()?;
    blocking(move || {
        repo.working_dir_changes()
            .map_err(|error| error.to_string())
    })
    .await
}

#[tauri::command]
async fn stage_files(
    paths: Vec<String>,
    open: State<'_, OpenRepo>,
    writes: State<'_, Writes>,
) -> Result<(), String> {
    writes
        .run(&open, move |repo| repo.stage_files(&paths))
        .await
}

#[tauri::command]
async fn unstage_files(
    paths: Vec<String>,
    open: State<'_, OpenRepo>,
    writes: State<'_, Writes>,
) -> Result<(), String> {
    writes
        .run(&open, move |repo| repo.unstage_files(&paths))
        .await
}

#[tauri::command]
async fn stage_all(open: State<'_, OpenRepo>, writes: State<'_, Writes>) -> Result<(), String> {
    writes.run(&open, Repo::stage_all).await
}

#[tauri::command]
async fn unstage_all(open: State<'_, OpenRepo>, writes: State<'_, Writes>) -> Result<(), String> {
    writes.run(&open, Repo::unstage_all).await
}

/// Stages hunks or lines of one Unstaged file.
#[tauri::command]
async fn stage_hunks(
    path: String,
    untracked: bool,
    picks: Vec<HunkPick>,
    open: State<'_, OpenRepo>,
    writes: State<'_, Writes>,
) -> Result<(), String> {
    writes
        .run(&open, move |repo| {
            repo.stage_hunks(&path, untracked, &picks)
        })
        .await
}

/// Unstages hunks or lines of one Staged file.
#[tauri::command]
async fn unstage_hunks(
    path: String,
    old_path: Option<String>,
    picks: Vec<HunkPick>,
    open: State<'_, OpenRepo>,
    writes: State<'_, Writes>,
) -> Result<(), String> {
    writes
        .run(&open, move |repo| {
            repo.unstage_hunks(&path, old_path.as_deref(), &picks)
        })
        .await
}

/// Commits the Staged zone with the commit box text (spec §17.1).
#[tauri::command]
async fn commit(
    message: String,
    open: State<'_, OpenRepo>,
    writes: State<'_, Writes>,
) -> Result<(), String> {
    writes.run(&open, move |repo| repo.commit(&message)).await
}

/// Discards whole Unstaged files (spec §16.4): untracked ones to the
/// Recycle Bin, tracked ones back to their index copy.
#[tauri::command]
async fn discard_files(
    paths: Vec<String>,
    open: State<'_, OpenRepo>,
    writes: State<'_, Writes>,
) -> Result<(), String> {
    writes
        .run(&open, move |repo| {
            repo.discard_files(&paths, &citadelle_git::recycle)
        })
        .await
}

/// Discards hunks or lines of one Unstaged file.
#[tauri::command]
async fn discard_hunks(
    path: String,
    untracked: bool,
    picks: Vec<HunkPick>,
    open: State<'_, OpenRepo>,
    writes: State<'_, Writes>,
) -> Result<(), String> {
    writes
        .run(&open, move |repo| {
            repo.discard_hunks(&path, untracked, &picks, &citadelle_git::recycle)
        })
        .await
}

/// The window layout from app state (spec §12).
#[tauri::command]
async fn load_layout() -> Result<Layout, String> {
    blocking(|| Ok(citadelle_core::load_layout(&state_path()))).await
}

/// Saves the window layout to app state.
#[tauri::command]
async fn save_layout(layout: Layout) -> Result<(), String> {
    blocking(move || {
        citadelle_core::save_layout(&state_path(), &layout).map_err(|error| error.to_string())
    })
    .await
}

pub fn run() {
    let args: Vec<String> = std::env::args().collect();
    let started_on = std::env::current_dir()
        .ok()
        .and_then(|cwd| launch::requested_path(&args, &cwd));
    // Decided before the window exists, so a bypassed session never sees a snippet.
    let snippets = Snippets::new(
        config::user_folder().join(snippets::FOLDER),
        state_path(),
        launch::bypasses_snippets(&args),
    );
    tauri::Builder::default()
        // First, so a second launch hands its path to this one and exits
        // before anything else starts (spec §28.2).
        .plugin(tauri_plugin_single_instance::init(|app, args, cwd| {
            if let Some(path) = launch::requested_path(&args, std::path::Path::new(&cwd)) {
                let _ = app.emit(launch::OPEN_PATH_EVENT, path);
            }
            if let Some(window) = app.get_webview_window("main") {
                let _ = window.unminimize();
                let _ = window.set_focus();
            }
        }))
        .setup(|app| Ok(window::setup(app)?))
        .plugin(tauri_plugin_dialog::init())
        .manage(OpenRepo::default())
        .manage(launch::LaunchPath(Mutex::new(started_on)))
        .manage(Arc::new(files::OpenFiles::default()))
        .manage(Config::new(state_path()))
        .manage(snippets)
        .manage(Writes::default())
        .manage(Runs::default())
        .manage(RepoWatch::default())
        .invoke_handler(tauri::generate_handler![
            check_git,
            open_repo,
            watch_repo,
            unwatch_repo,
            close_repo,
            load_tabs,
            save_tabs,
            launch_path,
            recent_repos,
            forget_repo,
            head_state,
            switch_branch,
            branch_tree,
            tree_write,
            load_branch_tree_state,
            save_branch_tree_state,
            history_page,
            merge_sides,
            hiding_merges,
            working_dir_counts,
            repo_fingerprint,
            commit_details,
            working_dir_changes,
            stage_files,
            unstage_files,
            stage_all,
            unstage_all,
            stage_hunks,
            unstage_hunks,
            commit,
            discard_files,
            discard_hunks,
            load_layout,
            save_layout,
            load_config,
            set_theme,
            set_ai_actions,
            set_time_format,
            set_graph,
            set_graph_width,
            set_collapse_merges,
            set_branch_tree_per_repo,
            date_locale,
            action_detail,
            open_config_file,
            open_licenses,
            load_snippets,
            set_snippet_enabled,
            set_snippet_order,
            reset_snippet_order,
            set_snippets_suspended,
            open_snippets_folder,
            open_devtools,
            check_snippets,
            place_actions,
            commit_box_actions,
            resolve_command,
            start_run,
            local_branches,
            cancel_run,
            remove_index_lock,
            repo_file_review,
            trust_repo_file,
            ignore_repo_file,
            operation,
            start_operation_run,
            mark_resolved,
            open_file,
            editor::editor_view,
            editor::save_editor_fields,
            editor::disable_action,
            editor::reset_action,
            editor::action_history,
            editor::undo_change,
            command_line::command_line_state,
            command_line::set_on_path,
            command_line::set_cit_alias
        ])
        .run(tauri::generate_context!())
        .expect("error while running Citadelle");
}
