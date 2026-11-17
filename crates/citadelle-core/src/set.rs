//! The three layers together (spec §5.3, §5.5): each file loads on its own,
//! a file that fails keeps its last good version in effect, and the effective
//! settings and actions come from combining what is in effect.

use crate::builtins;
use crate::error::ConfigError;
use crate::model::{Action, Layer, LayerFile, Place, Settings};
use crate::parse::parse_layer;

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
        }
    }

    /// Loads the user file from `text`, named `file` in error text. `None`
    /// means the file doesn't exist: it contributes nothing, without error.
    pub fn load_user(&mut self, file: &str, text: Option<&str>) -> Result<(), ConfigError> {
        let loaded = parse_layer(file, text.unwrap_or(""), Layer::User, &self.builtins);
        self.user.record(loaded)
    }

    /// Loads the repo file, as `load_user` does.
    pub fn load_repo(&mut self, file: &str, text: Option<&str>) -> Result<(), ConfigError> {
        let lower = self.layers_up_to(Layer::User);
        let loaded = parse_layer(file, text.unwrap_or(""), Layer::Repo, &lower);
        self.repo.record(loaded)
    }

    /// Forgets the repo file, last good version included: switching repo
    /// replaces the repo file (spec §11).
    pub fn close_repo(&mut self) {
        self.repo = Slot::default();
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
        }
        settings
    }

    /// The effective actions in place order (spec §5.3).
    pub fn actions(&self) -> Vec<Action> {
        self.layers_up_to(Layer::Repo)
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
        [&self.user, &self.repo]
            .into_iter()
            .filter_map(|slot| slot.good.as_ref())
            .flat_map(|file| file.warnings.iter().cloned())
            .collect()
    }

    fn layers_up_to(&self, top: Layer) -> Vec<Action> {
        let mut actions = self.builtins.clone();
        for (layer, slot) in [(Layer::User, &self.user), (Layer::Repo, &self.repo)] {
            if layer > top {
                break;
            }
            if let Some(file) = &slot.good {
                apply(&mut actions, file, layer);
            }
        }
        actions
    }
}

/// Applies one file's entries: an existing id is an override that keeps its
/// position; a new id is appended. An override whose target has since gone
/// (the lower file changed) is skipped.
fn apply(actions: &mut Vec<Action>, file: &LayerFile, layer: Layer) {
    for entry in &file.actions {
        match actions.iter_mut().find(|action| action.id == entry.id) {
            Some(action) => {
                action.apply(entry);
                action.overridden_by.push(layer);
            }
            None if entry.label.is_some() && entry.command.is_some() => {
                actions.push(Action::new(entry, layer));
            }
            None => {}
        }
    }
}
