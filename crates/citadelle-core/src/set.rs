//! The three layers together (spec §5.3, §5.5): each file loads on its own,
//! a file that fails keeps its last good version in effect, and the effective
//! settings and actions come from combining what is in effect.

use crate::builtins;
use crate::error::ConfigError;
use crate::model::{Action, Layer, LayerFile, Place, Settings};
use crate::parse::parse_layer;
use crate::review::{ReviewAction, TrustReview, line_diff};
use crate::shortcut::{RESERVED, canonical};
use crate::trust::Trust;

/// One file's slot: its last good version (memory only) and its current error.
#[derive(Debug, Default)]
struct Slot {
    good: Option<LayerFile>,
    error: Option<ConfigError>,
}

impl Slot {
    /// Records a load: success replaces the last good version and clears the
    /// error; failure keeps the last good version and records the error.
    fn record(&mut self, loaded: Result<LayerFile, ConfigError>) -> Result<(), ConfigError> {
        match loaded {
            Ok(file) => {
                self.good = Some(file);
                self.error = None;
                Ok(())
            }
            Err(error) => {
                self.error = Some(error.clone());
                Err(error)
            }
        }
    }
}

/// The built-in layer plus the user file and the open repo's repo file.
#[derive(Debug)]
pub struct ConfigSet {
    builtins: Vec<Action>,
    user: Slot,
    repo: Slot,
    /// The trust of the repo file version in effect; `None` without one.
    repo_trust: Option<Trust>,
}

impl Default for ConfigSet {
    fn default() -> Self {
        Self::with_builtins(builtins())
    }
}

impl ConfigSet {
    pub fn new() -> Self {
        Self::default()
    }

    /// A set over the given built-in layer (tests use their own).
    pub fn with_builtins(builtins: Vec<Action>) -> Self {
        Self {
            builtins,
            user: Slot::default(),
            repo: Slot::default(),
            repo_trust: None,
        }
    }

    /// Loads the user file from `text`, named `file` in error text. `None`
    /// means the file doesn't exist: it contributes nothing, without error.
    pub fn load_user(&mut self, file: &str, text: Option<&str>) -> Result<(), ConfigError> {
        let loaded = parse_layer(file, text.unwrap_or(""), Layer::User, &self.builtins);
        self.user.record(loaded)
    }

    /// Loads the repo file, as `load_user` does, with the trust of this
    /// version (spec §8). A version that fails keeps the last good one in
    /// effect with its trust.
    pub fn load_repo(
        &mut self,
        file: &str,
        text: Option<&str>,
        trust: Trust,
    ) -> Result<(), ConfigError> {
        let lower = self.layers_up_to(Layer::User);
        let loaded = parse_layer(file, text.unwrap_or(""), Layer::Repo, &lower);
        self.repo.record(loaded)?;
        self.repo_trust = text.map(|_| trust);
        Ok(())
    }

    /// The trust of the repo file version in effect; `None` when there is none.
    pub fn repo_trust(&self) -> Option<Trust> {
        self.repo_trust
    }

    /// Changes the trust of the repo file version in effect (the user trusted
    /// or ignored it in the window).
    pub fn set_repo_trust(&mut self, trust: Trust) {
        if self.repo_trust.is_some() {
            self.repo_trust = Some(trust);
        }
    }

    /// The trust review of the repo file version in effect, whose text is
    /// `content`, diffed against `base` (the latest trusted content) when
    /// there is one. A repo file that fails to load is not offered (spec §8).
    pub fn repo_review(&self, content: &str, base: Option<&str>) -> Option<TrustReview> {
        if self.repo.error.is_some() {
            return None;
        }
        let file = self.repo_file()?;
        let lower = self.layers_up_to(Layer::User);
        let actions = file
            .actions
            .iter()
            .map(|entry| {
                let target = lower.iter().find(|action| action.id == entry.id);
                ReviewAction {
                    id: entry.id.clone(),
                    label: entry
                        .label
                        .clone()
                        .or_else(|| target.map(|action| action.label.clone()))
                        .unwrap_or_default(),
                    command: entry
                        .command
                        .clone()
                        .or_else(|| target.map(|action| action.command.clone())),
                    is_override: target.is_some(),
                }
            })
            .collect();
        Some(TrustReview {
            actions,
            diff: base.map(|base| line_diff(base, content)),
        })
    }

    /// The repo file version in effect, as it loaded.
    pub fn repo_file(&self) -> Option<&LayerFile> {
        self.repo_trust.and(self.repo.good.as_ref())
    }

    /// Forgets the repo file, last good version included: switching repo
    /// replaces the repo file (spec §11).
    pub fn close_repo(&mut self) {
        self.repo = Slot::default();
        self.repo_trust = None;
    }

    pub fn user_error(&self) -> Option<&ConfigError> {
        self.user.error.as_ref()
    }

    pub fn repo_error(&self) -> Option<&ConfigError> {
        self.repo.error.as_ref()
    }

    /// The effective `[settings]`: the user file's, over the defaults.
    pub fn settings(&self) -> Settings {
        let mut settings = Settings::default();
        if let Some(entry) = self.user.good.as_ref().and_then(|file| file.settings) {
            if let Some(theme) = entry.theme {
                settings.theme = theme;
            }
            if let Some(ai_actions) = entry.ai_actions {
                settings.ai_actions = ai_actions;
            }
            if let Some(time_format) = entry.time_format {
                settings.time_format = time_format;
            }
            if let Some(graph) = entry.graph {
                settings.graph = graph;
            }
            if let Some(graph_width) = entry.graph_width {
                settings.graph_width = graph_width;
            }
            if let Some(graph_glow) = entry.graph_glow {
                settings.graph_glow = graph_glow;
            }
            if let Some(collapse_merges) = entry.collapse_merges {
                settings.collapse_merges = collapse_merges;
            }
            if let Some(per_repo) = entry.branch_tree_per_repo {
                settings.branch_tree_per_repo = per_repo;
            }
            if let Some(group) = entry.group_worktree_tabs {
                settings.group_worktree_tabs = group;
            }
        }
        settings
    }

    /// The effective actions in place order (spec §5.3).
    pub fn actions(&self) -> Vec<Action> {
        let mut actions = self.layers_up_to(Layer::Repo);
        let mut holders: std::collections::HashMap<String, String> = RESERVED
            .iter()
            .map(|(key, label)| (canonical(key), (*label).to_owned()))
            .collect();
        // A shortcut belongs to the layer/entry that last sets that field,
        // not the action's original definition or an unrelated override.
        let source = |action: &Action| {
            for (layer, slot) in [(Layer::Repo, &self.repo), (Layer::User, &self.user)] {
                if layer == Layer::Repo && self.repo_trust != Some(Trust::Trusted) {
                    continue;
                }
                if let Some(index) = slot.good.as_ref().and_then(|file| {
                    file.actions
                        .iter()
                        .position(|entry| entry.id == action.id && entry.shortcut.is_some())
                }) {
                    return (layer, index);
                }
            }
            (action.layer, 0)
        };
        let mut order: Vec<usize> = (0..actions.len()).collect();
        order.sort_by_key(|i| {
            let (layer, index) = source(&actions[*i]);
            (std::cmp::Reverse(layer), index)
        });
        for i in order {
            let action = &mut actions[i];
            if action.untrusted || !action.enabled || (action.ai && !self.settings().ai_actions) {
                continue;
            }
            let Some(shortcut) = action.shortcut.clone() else {
                continue;
            };
            let key = canonical(&shortcut);
            if let Some(holder) = holders.get(&key) {
                action.shortcut_warning = Some(format!(
                    "Action \"{}\": shortcut \"{shortcut}\" is ignored: held by {holder}",
                    action.id
                ));
                action.shortcut = None;
            } else {
                holders.insert(key, format!("{} ({})", action.label, action.id));
            }
        }
        actions
    }

    /// The actions that show in `place`, in place order (spec §20): disabled
    /// actions never show, nor AI actions while AI actions are off (§6.6).
    pub fn actions_in(&self, place: Place) -> Vec<Action> {
        let ai_actions = self.settings().ai_actions;
        self.actions()
            .into_iter()
            .filter(|action| action.enabled && action.places.contains(&place))
            .filter(|action| ai_actions || !action.ai)
            .collect()
    }

    /// Warnings of the files in effect (malformed shortcuts), bottom-up.
    pub fn warnings(&self) -> Vec<String> {
        let mut warnings: Vec<_> = [&self.user, &self.repo]
            .into_iter()
            .filter_map(|slot| slot.good.as_ref())
            .flat_map(|file| file.warnings.iter().cloned())
            .collect();
        for warning in self
            .actions()
            .into_iter()
            .filter_map(|action| action.shortcut_warning)
        {
            if !warnings.contains(&warning) {
                warnings.push(warning);
            }
        }
        warnings
    }

    /// The layers combined, before shortcut clashes are settled: what a
    /// write validates the file above against.
    pub(crate) fn layered(&self) -> Vec<Action> {
        self.layers_up_to(Layer::Repo)
    }

    fn layers_up_to(&self, top: Layer) -> Vec<Action> {
        let mut actions = self.builtins.clone();
        for (layer, slot) in [(Layer::User, &self.user), (Layer::Repo, &self.repo)] {
            if layer > top {
                break;
            }
            if let Some(file) = &slot.good {
                let trusted = layer != Layer::Repo || self.repo_trust == Some(Trust::Trusted);
                apply(&mut actions, file, layer, trusted);
            }
        }
        actions
    }
}

/// Applies one file's entries: an existing id is an override that keeps its
/// position; a new id is appended. An override whose target has since gone
/// (the lower file changed) is skipped. An untrusted file's overrides are
/// ignored and its new actions marked untrusted (spec §8).
fn apply(actions: &mut Vec<Action>, file: &LayerFile, layer: Layer, trusted: bool) {
    for entry in &file.actions {
        match actions.iter_mut().find(|action| action.id == entry.id) {
            Some(action) if trusted => {
                action.apply(entry, layer);
                action.overridden_by.push(layer);
            }
            Some(_) => {}
            None if entry.label.is_some() && entry.command.is_some() => {
                let mut action = Action::new(entry, layer);
                action.untrusted = !trusted;
                actions.push(action);
            }
            None => {}
        }
    }
}
