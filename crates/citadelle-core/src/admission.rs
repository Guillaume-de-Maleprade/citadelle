//! Run admission: whether an action may start a run now, and why not. The
//! window and the MCP server ask the same check and word the refusal
//! themselves. It decides only: resolving the command, starting the run and
//! clearing an unreviewed mark are the caller's.

use crate::changes::ConfigChange;
use crate::model::{Action, Place};
use crate::set::ConfigSet;
use crate::trust::hash_repo_file;

/// Who asks for a run, which decides how the action is looked up and whether
/// its unreviewed mark counts.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum Caller {
    /// The window, from `place`, or by the action's shortcut (`None`): it
    /// only runs an action the user could reach there.
    Window { place: Option<Place> },
    /// An agent over MCP: any action by its action id. It runs what it
    /// wrote, so an unreviewed mark asks nothing of it.
    Agent,
}

/// Why an action may not run, in the order they are checked.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum Refusal {
    /// No such action where the caller looked.
    Unknown,
    /// It comes from an untrusted or ignored repo file.
    NotTrusted,
    /// It is a disabled action.
    Disabled,
    /// It is an AI action and AI actions are off.
    AiOff,
    /// It is not the action the window showed: it or its unreviewed changes
    /// changed since.
    Changed,
    /// It asks for a confirmation, or is unreviewed, and got none.
    NeedsConfirm,
}

/// What a run is asked for.
pub enum Candidate<'a> {
    /// The action `id` of the config files.
    Saved {
        id: &'a str,
        caller: Caller,
        /// The action's fingerprint when the window showed it; an agent
        /// passes none.
        expected_fingerprint: Option<&'a str>,
    },
    /// The action editor's fields, run by its Test before they are saved:
    /// the user is looking at it, so only its confirmation is checked.
    Draft(Box<Action>),
}

/// An action that may run, with the agent changes its run reviews: every one
/// behind its unreviewed mark, since a marked action only runs from the
/// window's confirm dialog (spec §32.2).
#[derive(Debug)]
pub struct Admitted {
    pub action: Action,
    pub reviews: Vec<ConfigChange>,
}

/// A hash of `action` and the ids of its config changes in `unreviewed`: what
/// the window showed of it.
pub fn action_fingerprint(action: &Action, unreviewed: &[ConfigChange]) -> String {
    let ids: Vec<_> = unreviewed
        .iter()
        .filter(|change| change.action == action.id)
        .map(|change| &change.id)
        .collect();
    let bytes = serde_json::to_vec(&(action, ids)).expect("Action serializes to JSON");
    hash_repo_file(&bytes)
}

/// Whether `candidate` may start a run now. `unreviewed` is the agent changes
/// behind the unreviewed marks, read with the files `set` holds; `confirmed`
/// says the caller showed the command and got a yes.
pub fn admit(
    set: &ConfigSet,
    unreviewed: &[ConfigChange],
    candidate: Candidate,
    confirmed: bool,
) -> Result<Admitted, Refusal> {
    let (action, reviews) = match candidate {
        Candidate::Draft(action) => (*action, Vec::new()),
        Candidate::Saved {
            id,
            caller: Caller::Agent,
            ..
        } => (set.find(Caller::Agent, id)?, Vec::new()),
        Candidate::Saved {
            id,
            caller,
            expected_fingerprint,
        } => {
            let action = set.find(caller, id)?;
            if expected_fingerprint != Some(action_fingerprint(&action, unreviewed).as_str()) {
                return Err(Refusal::Changed);
            }
            let reviews = unreviewed
                .iter()
                .filter(|change| change.action == id)
                .cloned()
                .collect();
            (action, reviews)
        }
    };
    if !confirmed && (action.confirm.is_some() || !reviews.is_empty()) {
        return Err(Refusal::NeedsConfirm);
    }
    Ok(Admitted { action, reviews })
}

impl ConfigSet {
    /// The action `id` as `caller` reaches it, when it may run at all; a run
    /// also needs [`admit`].
    pub fn find(&self, caller: Caller, id: &str) -> Result<Action, Refusal> {
        let action = self
            .actions()
            .into_iter()
            .find(|action| action.id == id)
            .ok_or(Refusal::Unknown)?;
        let reached = match caller {
            Caller::Window { place: Some(place) } => action.places.contains(&place),
            Caller::Window { place: None } => action.shortcut.is_some(),
            Caller::Agent => true,
        };
        if !reached {
            return Err(Refusal::Unknown);
        }
        match self.unusable(&action) {
            Some(refusal) => Err(refusal),
            None => Ok(action),
        }
    }

    /// Why `action` runs for no caller, if so.
    pub(crate) fn unusable(&self, action: &Action) -> Option<Refusal> {
        if action.untrusted {
            return Some(Refusal::NotTrusted);
        }
        self.hidden(action)
    }

    /// Why `action` shows in no place, if so: a disabled action, or an AI
    /// action while AI actions are off (spec §6.6). An untrusted one still
    /// shows, greyed out.
    pub(crate) fn hidden(&self, action: &Action) -> Option<Refusal> {
        if !action.enabled {
            Some(Refusal::Disabled)
        } else if action.ai && !self.settings().ai_actions {
            Some(Refusal::AiOff)
        } else {
            None
        }
    }

    /// The actions a shortcut launches, in place order: the usable ones that
    /// hold a shortcut, whether or not they have a place.
    pub fn shortcut_actions(&self) -> Vec<Action> {
        self.actions()
            .into_iter()
            .filter(|action| action.shortcut.is_some() && self.unusable(action).is_none())
            .collect()
    }
}
