//! `citadelle mcp` driven as an MCP client drives it (spec §31): JSON-RPC
//! lines over the binary's stdin and stdout, with `%APPDATA%` pointed at a
//! temp folder.

use citadelle_core::USER_FOLDER_NAME;
use std::fs;
use std::io::{BufRead, BufReader, Write};
use std::path::Path;
use std::process::{Child, ChildStdin, Command, Stdio};
use std::sync::mpsc::{self, Receiver};
use std::thread;
use std::time::{Duration, Instant};

use serde_json::{Value, json};
use tempfile::TempDir;

const WAIT: Duration = Duration::from_secs(60);

/// A temp `%APPDATA%`, holding `Citadelle\config.toml` when given.
struct Home {
    appdata: TempDir,
}

impl Home {
    fn new(user_file: Option<&str>) -> Self {
        let appdata = tempfile::tempdir().unwrap();
        if let Some(text) = user_file {
            let folder = appdata.path().join(USER_FOLDER_NAME);
            fs::create_dir_all(&folder).unwrap();
            fs::write(folder.join("config.toml"), text).unwrap();
        }
        Self { appdata }
    }

    fn user_text(&self) -> String {
        fs::read_to_string(self.user_folder().join("config.toml")).unwrap_or_default()
    }

    fn state_file(&self) -> std::path::PathBuf {
        self.user_folder().join("state.json")
    }

    fn user_folder(&self) -> std::path::PathBuf {
        self.appdata.path().join(USER_FOLDER_NAME)
    }

    /// Starts the server and completes the MCP handshake.
    fn server(&self) -> Server {
        let mut child = Command::new(env!("CARGO_BIN_EXE_citadelle"))
            .arg("mcp")
            .env("APPDATA", self.appdata.path())
            .stdin(Stdio::piped())
            .stdout(Stdio::piped())
            .stderr(Stdio::null())
            .spawn()
            .unwrap();
        let stdout = child.stdout.take().unwrap();
        let (sender, lines) = mpsc::channel();
        thread::spawn(move || {
            for line in BufReader::new(stdout).lines() {
                let Ok(line) = line else { break };
                if sender.send(line).is_err() {
                    break;
                }
            }
        });
        let stdin = child.stdin.take();
        let mut server = Server {
            child,
            stdin,
            lines,
            next_id: 0,
        };
        let result = server.request(
            "initialize",
            json!({
                "protocolVersion": "2025-06-18",
                "capabilities": {},
                "clientInfo": { "name": "test", "version": "1" }
            }),
        );
        assert_eq!(result["serverInfo"]["name"], "citadelle", "{result}");
        server.send(json!({ "jsonrpc": "2.0", "method": "notifications/initialized" }));
        server
    }
}

/// A running `citadelle mcp`.
struct Server {
    child: Child,
    stdin: Option<ChildStdin>,
    lines: Receiver<String>,
    next_id: u64,
}

impl Server {
    fn send(&mut self, message: Value) {
        let stdin = self.stdin.as_mut().expect("stdin is open");
        writeln!(stdin, "{message}").unwrap();
        stdin.flush().unwrap();
    }

    /// The result of a request; panics on a JSON-RPC error.
    fn request(&mut self, method: &str, params: Value) -> Value {
        let response = self.response(method, params);
        assert!(response.get("error").is_none(), "{response}");
        response["result"].clone()
    }

    fn response(&mut self, method: &str, params: Value) -> Value {
        self.next_id += 1;
        let id = self.next_id;
        self.send(json!({ "jsonrpc": "2.0", "id": id, "method": method, "params": params }));
        let deadline = Instant::now() + WAIT;
        loop {
            let left = deadline.saturating_duration_since(Instant::now());
            let line = self
                .lines
                .recv_timeout(left)
                .unwrap_or_else(|_| panic!("no response to {method}"));
            let message: Value = serde_json::from_str(&line).unwrap();
            if message["id"] == json!(id) {
                return message;
            }
        }
    }

    /// A tool call's text and whether the tool refused.
    fn call(&mut self, tool: &str, arguments: Value) -> Called {
        let result = self.request(
            "tools/call",
            json!({ "name": tool, "arguments": arguments }),
        );
        let text = result["content"]
            .as_array()
            .unwrap_or_else(|| panic!("{result}"))
            .iter()
            .filter_map(|block| block["text"].as_str())
            .collect::<String>();
        Called {
            refused: result["isError"] == json!(true),
            text,
        }
    }

    /// A tool call that must succeed, its text parsed as JSON.
    fn ok(&mut self, tool: &str, arguments: Value) -> Value {
        let called = self.call(tool, arguments);
        assert!(!called.refused, "{tool} refused: {}", called.text);
        serde_json::from_str(&called.text).unwrap_or_else(|_| panic!("{}", called.text))
    }

    /// A tool call that must be refused; its message.
    fn refused(&mut self, tool: &str, arguments: Value) -> String {
        let called = self.call(tool, arguments);
        assert!(called.refused, "{tool} was not refused: {}", called.text);
        called.text
    }
}

impl Drop for Server {
    fn drop(&mut self) {
        let _ = self.child.kill();
        let _ = self.child.wait();
    }
}

struct Called {
    refused: bool,
    text: String,
}

/// A fresh git repo holding `.citadelle.toml` when given.
fn repo(repo_file: Option<&str>) -> TempDir {
    let dir = tempfile::tempdir().unwrap();
    git(dir.path(), &["init", "-q", "-b", "main"]);
    if let Some(text) = repo_file {
        fs::write(dir.path().join(".citadelle.toml"), text).unwrap();
    }
    dir
}

fn git(dir: &Path, args: &[&str]) {
    let status = Command::new("git")
        .args(args)
        .current_dir(dir)
        .status()
        .unwrap();
    assert!(status.success());
}

fn arg(path: &Path) -> &str {
    path.to_str().unwrap()
}

/// Trusts the repo file as it is now, as the window would.
fn trust(home: &Home, repo: &Path, text: &str) {
    let common_dir = citadelle_git::Repo::open(repo).unwrap().common_dir;
    let mut history = citadelle_core::TrustHistory::default();
    history.trust(&citadelle_core::hash_repo_file(text.as_bytes()), text);
    citadelle_core::save_trust_history(&home.state_file(), &common_dir, &history).unwrap();
}

#[test]
fn the_server_lists_every_tool_and_exits_on_end_of_input() {
    let home = Home::new(None);
    let mut server = home.server();

    let tools = server.request("tools/list", json!({}));
    let mut names: Vec<&str> = tools["tools"]
        .as_array()
        .unwrap()
        .iter()
        .map(|tool| tool["name"].as_str().unwrap())
        .collect();
    names.sort();
    assert_eq!(
        names,
        [
            "add_action",
            "describe_schema",
            "get_action",
            "list_actions",
            "list_changes",
            "list_icons",
            "open_repo",
            "remove_action",
            "review_repo_file",
            "run_action",
            "undo_change",
            "update_action",
        ]
    );

    drop(server.stdin.take());
    let deadline = Instant::now() + Duration::from_secs(10);
    loop {
        if let Some(status) = server.child.try_wait().unwrap() {
            assert!(status.success(), "{status}");
            break;
        }
        assert!(
            Instant::now() < deadline,
            "still running after end of input"
        );
        thread::sleep(Duration::from_millis(20));
    }
}

#[test]
fn describe_schema_is_the_core_schema() {
    let home = Home::new(None);
    let mut server = home.server();

    let schema = server.ok("describe_schema", json!({}));

    assert_eq!(
        schema,
        serde_json::to_value(citadelle_core::schema()).unwrap()
    );
    assert!(
        schema["lucide"]["count"].as_u64().unwrap() > 1000,
        "{schema}"
    );
}

#[test]
fn list_icons_searches_lucide_names() {
    let home = Home::new(None);
    let mut server = home.server();

    let found = server.ok("list_icons", json!({ "query": "fork" }));
    assert!(
        found["icons"]
            .as_array()
            .unwrap()
            .iter()
            .any(|name| name == "git-fork"),
        "{found}"
    );
}

#[test]
fn an_action_added_over_mcp_is_written_to_the_user_file_and_unreviewed() {
    let home = Home::new(None);
    let mut server = home.server();

    let written = server.ok(
        "add_action",
        json!({ "action": {
            "label": "Show",
            "id": "show",
            "command": "git show ${sha}",
            "places": ["commit"],
            "inputs": [{ "name": "mode", "type": "choice", "options": ["a", "b"] }],
        }}),
    );
    assert_eq!(written["action"]["label"], "Show", "{written}");
    assert_eq!(written["change"]["writer"], "mcp", "{written}");
    let text = home.user_text();
    assert!(text.starts_with("[[action]]\nid = \"show\""), "{text}");

    let listed = server.ok("list_actions", json!({}));
    let show = listed["actions"]
        .as_array()
        .unwrap()
        .iter()
        .find(|action| action["id"] == "show")
        .unwrap_or_else(|| panic!("{listed}"));
    assert_eq!(show["unreviewed"], true, "{show}");
    assert_eq!(show["layer"], "user", "{show}");

    let got = server.ok("get_action", json!({ "id": "show" }));
    assert_eq!(got["fieldSources"]["command"], "user", "{got}");
    assert_eq!(got["inputs"][0]["name"], "mode", "{got}");

    let message = server.refused(
        "add_action",
        json!({ "action": { "id": "show", "label": "Again", "command": "true" } }),
    );
    assert!(message.contains("already"), "{message}");
}

#[test]
fn update_on_a_built_in_writes_an_override_and_null_unsets_a_field() {
    let home = Home::new(None);
    let mut server = home.server();

    let written = server.ok(
        "update_action",
        json!({ "id": "builtin.push", "fields": { "enabled": false, "label": "Ship" } }),
    );
    assert_eq!(written["action"]["enabled"], false, "{written}");
    let text = home.user_text();
    assert!(text.contains("id = \"builtin.push\""), "{text}");
    assert!(text.contains("enabled = false"), "{text}");

    server.ok(
        "update_action",
        json!({ "id": "builtin.push", "fields": { "label": null } }),
    );
    let text = home.user_text();
    assert!(!text.contains("Ship"), "{text}");
    assert!(text.contains("enabled = false"), "{text}");

    let message = server.refused(
        "update_action",
        json!({ "id": "builtin.push", "fields": { "places": "toolbar" } }),
    );
    assert!(message.contains("places"), "{message}");
}

#[test]
fn removing_a_built_in_is_refused_with_the_hint() {
    let home = Home::new(None);
    let mut server = home.server();

    let message = server.refused("remove_action", json!({ "id": "builtin.push" }));

    assert!(message.contains("enabled: false"), "{message}");
}

#[test]
fn remove_takes_the_entry_out_and_undo_puts_it_back() {
    let home = Home::new(Some(
        "[[action]]\nid = \"hello\"\nlabel = \"Hello\"\ncommand = \"echo hi\"\n",
    ));
    let mut server = home.server();

    let written = server.ok("remove_action", json!({ "id": "hello" }));
    assert!(!home.user_text().contains("hello"));

    let changes = server.ok("list_changes", json!({ "action": "hello" }));
    assert_eq!(changes[0]["id"], written["change"]["id"], "{changes}");

    server.ok(
        "undo_change",
        json!({ "change_id": written["change"]["id"] }),
    );
    assert!(home.user_text().contains("id = \"hello\""));
    let changes = server.ok("list_changes", json!({}));
    assert_eq!(changes.as_array().unwrap().len(), 2, "{changes}");

    // The undo is newer than the removal now.
    let message = server.refused(
        "undo_change",
        json!({ "change_id": written["change"]["id"] }),
    );
    assert!(!message.is_empty());
}

const DEPLOY: &str = "[[action]]\nid = \"deploy\"\nlabel = \"Deploy\"\ncommand = \"echo deploying ${branch}\"\nplaces = [\"branch\"]\n";

#[test]
fn a_repo_target_needs_the_repo_and_writes_its_repo_file() {
    let home = Home::new(None);
    let repo = repo(Some(DEPLOY));
    let mut server = home.server();

    let message = server.refused(
        "update_action",
        json!({ "id": "deploy", "target": "repo", "fields": { "label": "Ship" } }),
    );
    assert!(message.contains("repo"), "{message}");

    server.ok(
        "update_action",
        json!({
            "id": "deploy",
            "target": "repo",
            "repo": arg(repo.path()),
            "fields": { "label": "Ship" },
        }),
    );
    let text = fs::read_to_string(repo.path().join(".citadelle.toml")).unwrap();
    assert!(text.contains("label = \"Ship\""), "{text}");
    assert!(!home.user_text().contains("Ship"));
}

const ACTIONS: &str = r#"
[[action]]
id = "show"
label = "Show"
command = "echo ${sha} ${file}"
places = ["file"]

[[action]]
id = "wipe"
label = "Wipe"
command = "echo wiping ${files}"
multi = true
confirm = "Really wipe?"

[[action]]
id = "draft"
label = "Draft"
command = "echo drafting"
ai = true

[[action]]
id = "greet"
label = "Greet"
command = "echo hello ${who}; echo oops >&2; exit 3"
inputs = [{ name = "who", type = "text" }]
"#;

#[test]
fn run_action_resolves_quotes_and_runs_in_the_repo() {
    let home = Home::new(Some(ACTIONS));
    let repo = repo(None);
    let mut server = home.server();
    let repo_arg = arg(repo.path());

    let dry = server.ok(
        "run_action",
        json!({
            "id": "show",
            "repo": repo_arg,
            "values": { "sha": "abc", "file": "a b.txt" },
            "dry_run": true,
        }),
    );
    assert_eq!(dry, json!({ "command": "echo 'abc' 'a b.txt'" }));

    let message = server.refused("run_action", json!({ "id": "show", "repo": repo_arg }));
    assert!(message.contains("${sha}"), "{message}");

    let ran = server.ok(
        "run_action",
        json!({ "id": "greet", "repo": repo_arg, "inputs": { "who": "it's me" } }),
    );
    assert_eq!(
        ran["command"], "echo hello 'it'\\''s me'; echo oops >&2; exit 3",
        "{ran}"
    );
    assert_eq!(ran["stdout"], "hello it's me", "{ran}");
    assert_eq!(ran["stderr"], "oops", "{ran}");
    assert_eq!(ran["exitCode"], 3, "{ran}");

    let message = server.refused(
        "run_action",
        json!({ "id": "greet", "repo": repo_arg, "inputs": { "whom": "x" } }),
    );
    assert!(message.contains("whom"), "{message}");
}

#[test]
fn a_confirm_action_runs_only_once_confirmed() {
    let home = Home::new(Some(ACTIONS));
    let repo = repo(None);
    let mut server = home.server();
    let args = json!({ "id": "wipe", "repo": arg(repo.path()), "values": { "files": ["b", "a"] } });

    let message = server.refused("run_action", args.clone());
    assert!(message.contains("echo wiping 'b' 'a'"), "{message}");
    assert!(message.contains("Really wipe?"), "{message}");

    let mut confirmed = args;
    confirmed["confirmed"] = json!(true);
    let ran = server.ok("run_action", confirmed);
    assert_eq!(ran["stdout"], "wiping b a", "{ran}");
    assert_eq!(ran["exitCode"], 0, "{ran}");
}

#[test]
fn a_run_past_its_timeout_is_killed() {
    let home = Home::new(Some(
        "[[action]]\nid = \"slow\"\nlabel = \"Slow\"\ncommand = \"sleep 30\"\ntimeout = 1\n",
    ));
    let repo = repo(None);
    let mut server = home.server();
    let started = Instant::now();

    let ran = server.ok(
        "run_action",
        json!({ "id": "slow", "repo": arg(repo.path()) }),
    );

    assert_eq!(
        ran["outcome"],
        json!({ "kind": "timedOut", "seconds": 1 }),
        "{ran}"
    );
    assert_eq!(ran["exitCode"], Value::Null, "{ran}");
    assert!(started.elapsed() < Duration::from_secs(20));
}

#[test]
fn a_detached_action_returns_started_without_output() {
    let home = Home::new(Some(
        "[[action]]\nid = \"serve\"\nlabel = \"Serve\"\ncommand = \"echo hi; sleep 3\"\ndetach = true\n",
    ));
    let repo = repo(None);
    let started = Instant::now();

    let ran = home.server().ok(
        "run_action",
        json!({ "id": "serve", "repo": arg(repo.path()) }),
    );

    assert_eq!(ran["outcome"], json!({ "kind": "started" }), "{ran}");
    assert_eq!(ran.get("stdout"), None, "{ran}");
    assert!(started.elapsed() < Duration::from_secs(20));
}

#[test]
fn an_ai_action_is_refused_while_ai_actions_are_off() {
    let home = Home::new(Some(&format!("[settings]\nai_actions = false\n{ACTIONS}")));
    let repo = repo(None);
    let mut server = home.server();

    let message = server.refused(
        "run_action",
        json!({ "id": "draft", "repo": arg(repo.path()) }),
    );

    assert!(message.contains("AI actions are off"), "{message}");
}

#[test]
fn a_disabled_action_is_refused_but_dry_run_works() {
    let home = Home::new(Some(
        "[[action]]\nid = \"off\"\nlabel = \"Off\"\ncommand = \"echo ran\"\nenabled = false\n",
    ));
    let repo = repo(None);
    let mut server = home.server();
    let args = json!({ "id": "off", "repo": arg(repo.path()) });

    let message = server.refused("run_action", args.clone());
    assert!(message.contains("disabled"), "{message}");
    assert!(message.contains("update_action"), "{message}");

    let mut dry = args;
    dry["dry_run"] = json!(true);
    assert_eq!(server.ok("run_action", dry)["command"], "echo ran");
}

#[test]
fn an_untrusted_repo_file_action_is_refused_but_dry_run_works() {
    let home = Home::new(None);
    let repo = repo(Some(DEPLOY));
    let mut server = home.server();
    let args = json!({ "id": "deploy", "repo": arg(repo.path()), "values": { "branch": "main" } });

    let message = server.refused("run_action", args.clone());
    assert!(message.contains("review_repo_file"), "{message}");

    let mut dry = args.clone();
    dry["dry_run"] = json!(true);
    assert_eq!(
        server.ok("run_action", dry)["command"],
        "echo deploying 'main'"
    );

    trust(&home, repo.path(), DEPLOY);
    let ran = server.ok("run_action", args);
    assert_eq!(ran["stdout"], "deploying main", "{ran}");
}

#[test]
fn review_repo_file_shows_trust_commands_and_the_diff_since_trusted() {
    let home = Home::new(None);
    let repo = repo(Some(DEPLOY));
    trust(&home, repo.path(), DEPLOY);
    let changed = DEPLOY.replace("echo deploying", "git push --force origin");
    fs::write(repo.path().join(".citadelle.toml"), &changed).unwrap();
    let mut server = home.server();

    let review = server.ok("review_repo_file", json!({ "repo": arg(repo.path()) }));

    assert_eq!(review["trust"], "untrusted", "{review}");
    assert_eq!(
        review["actions"][0]["command"], "git push --force origin ${branch}",
        "{review}"
    );
    let diff = review["diffSinceTrusted"].as_array().unwrap();
    let added =
        json!({ "kind": "added", "text": "command = \"git push --force origin ${branch}\"" });
    let removed = json!({ "kind": "removed", "text": "command = \"echo deploying ${branch}\"" });
    assert!(diff.contains(&added), "{review}");
    assert!(diff.contains(&removed), "{review}");
}

#[test]
fn open_repo_refuses_a_missing_folder() {
    let home = Home::new(None);
    let mut server = home.server();
    let missing = home.appdata.path().join("missing");

    let message = server.refused("open_repo", json!({ "path": arg(&missing) }));

    assert!(message.contains("missing"), "{message}");
}

#[test]
fn the_review_actions_prompt_points_at_the_tools() {
    let home = Home::new(None);
    let mut server = home.server();

    let prompts = server.request("prompts/list", json!({}));
    assert_eq!(prompts["prompts"][0]["name"], "review_actions", "{prompts}");

    let prompt = server.request(
        "prompts/get",
        json!({ "name": "review_actions", "arguments": { "repo": "C:/work", "ids": "deploy" } }),
    );
    let text = prompt["messages"][0]["content"]["text"].as_str().unwrap();
    for needle in [
        "list_actions",
        "review_repo_file",
        "C:/work",
        "deploy",
        "confirm",
        "quoting",
        "label",
    ] {
        assert!(text.contains(needle), "{needle}: {text}");
    }
}
