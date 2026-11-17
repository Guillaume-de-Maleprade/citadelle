//! `citadelle.exe`, the console binary (spec §28, §30): opens the app on a
//! repo and works on the config files with the app closed or running. Links
//! `citadelle-core` and `citadelle-git`, never Tauri.

mod check;
mod open;
mod schema;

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
