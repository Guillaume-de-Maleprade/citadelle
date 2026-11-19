//! `citadelle.exe`, the console binary (spec §28, §30): opens the app on a
//! repo and works on the config files with the app closed or running. Links
//! `citadelle-core` and `citadelle-git`, never Tauri.

mod actions;
mod check;
mod mcp;
mod open;
mod schema;
mod shared;

use std::io::Write;
use std::path::PathBuf;
use std::process::ExitCode;

use clap::{Parser, Subcommand};

#[derive(Parser)]
#[command(
    name = "citadelle",
    bin_name = "citadelle",
    version,
    about = "Citadelle, a Git client built around your own actions",
    args_conflicts_with_subcommands = true
)]
struct Cli {
    #[command(subcommand)]
    command: Option<Command>,
    /// Opens the app on this repo, or switches the running app to it.
    #[arg(default_value = ".")]
    path: PathBuf,
}

#[derive(Subcommand)]
enum Command {
    /// Validates the user file and, with a repo, its repo file; then lists the resulting actions.
    Check {
        /// The repo whose repo file to check too.
        repo: Option<PathBuf>,
        /// Prints JSON for scripts.
        #[arg(long)]
        json: bool,
    },
    /// Places, variables per place, input types and field rules.
    Schema {
        /// Prints JSON for scripts.
        #[arg(long)]
        json: bool,
    },
    /// Icon names for `icon =`: the client's own, or a pack's matching a search.
    Icons {
        /// The icon pack, e.g. lucide; without it, the client's own icons.
        pack: Option<String>,
        /// Part of a name or an alias.
        #[arg(default_value = "")]
        search: String,
        /// Prints JSON for scripts.
        #[arg(long)]
        json: bool,
    },
    /// Reads and writes actions in the user file or, with --repo, a repo file.
    Actions {
        #[command(subcommand)]
        command: ActionsCommand,
    },
    /// The config change history, and undo.
    Changes {
        #[command(subcommand)]
        command: ChangesCommand,
    },
    /// Runs the stdio MCP server: `claude mcp add citadelle -- citadelle mcp`.
    Mcp,
}

#[derive(Subcommand)]
enum ActionsCommand {
    /// Effective actions, each with its source layer and marks.
    List {
        /// The repo whose repo file to read too.
        #[arg(long)]
        repo: Option<PathBuf>,
        /// Prints JSON for scripts.
        #[arg(long)]
        json: bool,
    },
    /// One action, with where each field comes from.
    Get {
        id: String,
        /// The repo whose repo file to read too.
        #[arg(long)]
        repo: Option<PathBuf>,
        /// Prints JSON for scripts.
        #[arg(long)]
        json: bool,
    },
    /// Adds the action read as one [[action]] TOML block from --from or stdin.
    Add {
        /// Writes to this repo's repo file instead of the user file.
        #[arg(long)]
        repo: Option<PathBuf>,
        /// Reads the block from this file instead of stdin.
        #[arg(long)]
        from: Option<PathBuf>,
        /// Prints JSON for scripts.
        #[arg(long)]
        json: bool,
    },
    /// Updates fields; on a built-in or lower-layer action, writes an override.
    Update {
        id: String,
        /// Writes to this repo's repo file instead of the user file.
        #[arg(long)]
        repo: Option<PathBuf>,
        /// <field>=<toml value>, e.g. label="Ship" or places=["toolbar"].
        #[arg(long = "set", value_name = "FIELD=VALUE")]
        set: Vec<String>,
        /// Removes a field from the entry.
        #[arg(long = "unset", value_name = "FIELD")]
        unset: Vec<String>,
        /// Prints JSON for scripts.
        #[arg(long)]
        json: bool,
    },
    /// Removes the action's entry from the target file.
    Remove {
        id: String,
        /// Writes to this repo's repo file instead of the user file.
        #[arg(long)]
        repo: Option<PathBuf>,
        /// Prints JSON for scripts.
        #[arg(long)]
        json: bool,
    },
    /// Prints the target file's [[action]] entries as TOML.
    Export {
        /// Exports this repo's repo file instead of the user file.
        #[arg(long)]
        repo: Option<PathBuf>,
        /// Prints the entries as a JSON array for scripts.
        #[arg(long)]
        json: bool,
    },
    /// Adds or updates every [[action]] in the file; stops at the first refusal.
    Import {
        file: PathBuf,
        /// Writes to this repo's repo file instead of the user file.
        #[arg(long)]
        repo: Option<PathBuf>,
        /// Prints JSON for scripts.
        #[arg(long)]
        json: bool,
    },
}

#[derive(Subcommand)]
enum ChangesCommand {
    /// The config change history, newest first.
    List {
        /// Only this action's changes.
        #[arg(long)]
        action: Option<String>,
        /// Prints JSON for scripts.
        #[arg(long)]
        json: bool,
    },
    /// Puts the change's action back as it was before the change.
    Undo {
        change_id: String,
        /// Prints JSON for scripts.
        #[arg(long)]
        json: bool,
    },
}

/// What a command printed and its exit code.
pub struct Outcome {
    pub stdout: String,
    pub code: i32,
}

/// Why a command did nothing (spec §28.1 exit codes).
#[derive(Debug)]
pub enum Failure {
    /// Exit 1.
    Refused(String),
    /// Exit 2, as clap's own argument errors.
    BadArgument(String),
}

fn main() -> ExitCode {
    let cli = Cli::parse();
    let result = match cli.command {
        Some(Command::Check { repo, json }) => check::run(repo.as_deref(), json),
        Some(Command::Schema { json }) => {
            let schema = citadelle_core::schema();
            Ok(Outcome {
                stdout: if json {
                    serde_json::to_string_pretty(&schema).expect("the schema serializes") + "\n"
                } else {
                    schema::human(&schema)
                },
                code: 0,
            })
        }
        Some(Command::Icons { pack, search, json }) => {
            citadelle_core::list_icons(pack.as_deref(), &search)
                .map(|icons| Outcome {
                    stdout: if json {
                        shared::json_line(&icons)
                    } else {
                        icons
                            .iter()
                            .map(|name| {
                                format!(
                                    "{name}
"
                                )
                            })
                            .collect()
                    },
                    code: 0,
                })
                .map_err(Failure::Refused)
        }
        Some(Command::Actions { command }) => match command {
            ActionsCommand::List { repo, json } => actions::list(repo.as_deref(), json),
            ActionsCommand::Get { id, repo, json } => actions::get(&id, repo.as_deref(), json),
            ActionsCommand::Add { repo, from, json } => {
                actions::add(repo.as_deref(), from.as_deref(), json)
            }
            ActionsCommand::Update {
                id,
                repo,
                set,
                unset,
                json,
            } => actions::update(&id, repo.as_deref(), &set, &unset, json),
            ActionsCommand::Remove { id, repo, json } => {
                actions::remove(&id, repo.as_deref(), json)
            }
            ActionsCommand::Export { repo, json } => actions::export(repo.as_deref(), json),
            ActionsCommand::Import { file, repo, json } => {
                actions::import(&file, repo.as_deref(), json)
            }
        },
        Some(Command::Changes { command }) => match command {
            ChangesCommand::List { action, json } => actions::changes_list(action.as_deref(), json),
            ChangesCommand::Undo { change_id, json } => actions::changes_undo(&change_id, json),
        },
        Some(Command::Mcp) => mcp::run(),
        None => open::run(&cli.path),
    };
    match result {
        Ok(outcome) => {
            let mut stdout = std::io::stdout().lock();
            let _ = stdout.write_all(outcome.stdout.as_bytes());
            let _ = stdout.flush();
            ExitCode::from(outcome.code as u8)
        }
        Err(Failure::Refused(message)) => {
            eprintln!("error: {message}");
            ExitCode::from(1)
        }
        Err(Failure::BadArgument(message)) => {
            eprintln!("error: {message}");
            ExitCode::from(2)
        }
    }
}
