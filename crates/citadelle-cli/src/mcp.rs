//! `citadelle mcp` (spec §31): the stdio MCP server. This file is the `rmcp`
//! adapter: tool and prompt declarations that hand their arguments to
//! [`tools`], where the work is done. Every tool answers with JSON text;
//! a refusal is a tool error (`isError`) whose text says why.

mod run_tool;
mod tools;

use rmcp::handler::server::router::prompt::PromptRouter;
use rmcp::handler::server::router::tool::ToolRouter;
use rmcp::handler::server::wrapper::Parameters;
use rmcp::model::{Implementation, PromptMessage, Role, ServerCapabilities, ServerConfig};
use rmcp::{
    ServerHandler, ServiceExt, prompt, prompt_handler, prompt_router, tool, tool_handler,
    tool_router,
};

use crate::{Failure, Outcome};

use run_tool::RunArgs;
use tools::{
    ActionArgs, ChangeArgs, ChangeTargetArgs, ChangesArgs, IconsArgs, IdArgs, OpenArgs, RepoArgs,
    ReviewArgs, ReviewPromptArgs, UpdateArgs,
};

/// What a tool returns: JSON text, or the refusal's message.
type Answer = Result<String, String>;

#[derive(Clone)]
pub struct Citadelle {
    tool_router: ToolRouter<Self>,
    prompt_router: PromptRouter<Self>,
}

#[tool_router]
impl Citadelle {
    fn new() -> Self {
        Self {
            tool_router: Self::tool_router(),
            prompt_router: Self::prompt_router(),
        }
    }

    #[tool(
        description = "The action schema: places, the variables each place fills, input types, every [[action]] field with its rules, and the Lucide version and icon count."
    )]
    async fn describe_schema(&self) -> Answer {
        tools::describe_schema()
    }

    #[tool(
        description = "Lucide icon names matching `query` (by name or alias), exact match first; every name without `query`. Returns current names only; write one as is in `icon`, e.g. git-fork. Lucide's names work as you know them: steer the search with them."
    )]
    async fn list_icons(&self, Parameters(args): Parameters<IconsArgs>) -> Answer {
        tools::list_icons(args)
    }

    #[tool(
        description = "Effective actions, each with its source layer, the layers overriding it, and its disabled, untrusted, unreviewed and AI marks. Without `repo`: built-in and user actions only."
    )]
    async fn list_actions(&self, Parameters(args): Parameters<RepoArgs>) -> Answer {
        tools::list_actions(args)
    }

    #[tool(
        description = "One effective action, with the layer each field comes from (`fieldSources`)."
    )]
    async fn get_action(&self, Parameters(args): Parameters<IdArgs>) -> Answer {
        tools::get_action(args)
    }

    #[tool(
        description = "Adds an action to the user file (default) or, with target \"repo\" and `repo`, to that repo's repo file. `action` is an object of [[action]] fields (see describe_schema), id included. An id from a lower layer makes the entry an override. `command` runs as POSIX `sh -c` (Git for Windows' `sh` on Windows) in the repo folder, with path conversion off: use Unix syntax, and Windows switches as `cmd /c`, not `cmd //c`. The action is marked unreviewed until the user saves or runs it in the window."
    )]
    async fn add_action(&self, Parameters(args): Parameters<ActionArgs>) -> Answer {
        tools::add_action(args)
    }

    #[tool(
        description = "Changes fields of an action in the user file (default) or, with target \"repo\" and `repo`, the repo file. `fields` maps field names to new values; null removes the field from the entry. On a built-in or an action from a lower layer, writes an override holding only the changed fields. `command` runs as POSIX `sh -c` (Git for Windows' `sh` on Windows) in the repo folder, with path conversion off: use Unix syntax, and Windows switches as `cmd /c`, not `cmd //c`."
    )]
    async fn update_action(&self, Parameters(args): Parameters<UpdateArgs>) -> Answer {
        tools::update_action(args)
    }

    #[tool(
        description = "Removes an action's entry from the user file (default) or, with target \"repo\" and `repo`, the repo file. On an override the action falls back to the layer underneath. Refused on a built-in: set `enabled: false` with update_action instead."
    )]
    async fn remove_action(&self, Parameters(args): Parameters<ChangeTargetArgs>) -> Answer {
        tools::remove_action(args)
    }

    #[tool(
        description = "Runs an action in a repo: fills its variables from `values` (sha, shas, file, files, branch; plural values in your order) and `inputs`, quotes them, and runs `sh -c` in the repo folder. Returns the resolved command, stdout, stderr and exit code; a detached action (`detach = true`) returns the command and the outcome `started` at once, with no output. `dry_run: true` returns the resolved command only. An action with `confirm` is refused unless `confirmed: true`: show the user the command first. Refused for an untrusted repo file's actions (see review_repo_file) and for AI actions while AI actions are off."
    )]
    async fn run_action(&self, Parameters(args): Parameters<RunArgs>) -> Answer {
        tokio::task::spawn_blocking(move || run_tool::run_action(args))
            .await
            .unwrap_or_else(|error| Err(format!("The run stopped unexpectedly: {error}")))
    }

    #[tool(
        description = "The config change history, newest first; with `action`, only that action's changes."
    )]
    async fn list_changes(&self, Parameters(args): Parameters<ChangesArgs>) -> Answer {
        tools::list_changes(args)
    }

    #[tool(
        description = "Undoes a config change: puts its action's entry back as it was before. Refused when the action has changed since."
    )]
    async fn undo_change(&self, Parameters(args): Parameters<ChangeArgs>) -> Answer {
        tools::undo_change(args)
    }

    #[tool(
        description = "Read only: a repo file's trust state, each of its actions with its full command, and the line diff since the latest version the user trusted. Trust is granted in the window only."
    )]
    async fn review_repo_file(&self, Parameters(args): Parameters<ReviewArgs>) -> Answer {
        tools::review_repo_file(args)
    }

    #[tool(
        description = "Opens the Citadelle window on a repo folder, or switches the running window to it."
    )]
    async fn open_repo(&self, Parameters(args): Parameters<OpenArgs>) -> Answer {
        tools::open_repo(args)
    }
}

#[prompt_router]
impl Citadelle {
    #[prompt(
        name = "review_actions",
        description = "Review Citadelle actions for bugs, destructive effects, a missing confirm and label mismatches."
    )]
    async fn review_actions(
        &self,
        Parameters(args): Parameters<ReviewPromptArgs>,
    ) -> Vec<PromptMessage> {
        vec![PromptMessage::new_text(
            Role::User,
            tools::review_prompt(&args),
        )]
    }
}

#[tool_handler(router = self.tool_router)]
#[prompt_handler(router = self.prompt_router)]
impl ServerHandler for Citadelle {
    fn get_info(&self) -> ServerConfig {
        ServerConfig::new(
            ServerCapabilities::builder()
                .enable_tools()
                .enable_prompts()
                .build(),
        )
        .with_server_info(Implementation::new("citadelle", env!("CARGO_PKG_VERSION")))
        .with_instructions(
            "Citadelle's actions: list, read, add, change, remove and run them, and undo changes. \
             Call describe_schema before writing an action.",
        )
    }
}

/// Serves MCP over stdin and stdout until the client closes stdin.
pub fn run() -> Result<Outcome, Failure> {
    let runtime = tokio::runtime::Builder::new_multi_thread()
        .enable_all()
        .build()
        .map_err(|error| Failure::Refused(format!("Could not start the MCP server: {error}")))?;
    runtime
        .block_on(async {
            let service = Citadelle::new()
                .serve(rmcp::transport::stdio())
                .await
                .map_err(|error| error.to_string())?;
            service.waiting().await.map_err(|error| error.to_string())?;
            Ok::<_, String>(())
        })
        .map_err(|error| Failure::Refused(format!("MCP server: {error}")))?;
    // A pending stdin read can't be cancelled; don't wait for it.
    runtime.shutdown_background();
    Ok(Outcome {
        stdout: String::new(),
        code: 0,
    })
}
