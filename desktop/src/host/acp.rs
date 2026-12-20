//! What the app checks in the ACP messages between an agent and the editor. The agent's
//! permission requests never reach the editor: calls to OpenPencil's own tools are allowed here,
//! and every other request goes to the permission window, which only the app opens. Sessions the
//! editor opens get the app's working folder, the app's own session options, and only HTTP MCP
//! servers, and a mode that never asks before running tools waits for the person to confirm it. A
//! session that opens in such a mode, as Claude Code's open in Auto, is moved to one that asks
//! before the editor hears of it.

use std::collections::{HashMap, HashSet};
use std::sync::atomic::{AtomicU16, Ordering};
use std::sync::Arc;

use serde::Deserialize;
use serde_json::{json, Map, Value};

use super::jsonrpc::{self, Id};
use super::program::Agent;

/// OpenPencil's MCP server name; `OPEN_PENCIL_MCP_SERVER` in `packages/core`.
const OWN_SERVER: &str = "open-pencil";

/// Methods that open a session, and so name its folder, options, and MCP servers.
const SESSION_OPENERS: &[&str] = &[
    "session/new",
    "session/load",
    "session/resume",
    "session/fork",
];

/// The modes in which an agent runs tools without asking the person, by the values its sessions
/// offer: Claude Code's `bypassPermissions`, and `auto`, where Claude's own classifier decides;
/// Codex's `agent-full-access`; and Gemini CLI's `yolo`.
fn never_asks(agent: Agent, value: &str) -> bool {
    matches!(
        (agent, value),
        (Agent::ClaudeCode, "bypassPermissions" | "auto")
            | (Agent::Codex, "agent-full-access")
            | (Agent::GeminiCli, "yolo")
    )
}

/// The mode a session that opened in one that never asks is moved to: the agent's own default
/// that asks, or Codex's sandboxed agent mode.
fn asking_mode(agent: Agent) -> Option<&'static str> {
    match agent {
        Agent::ClaudeCode | Agent::GeminiCli => Some("default"),
        Agent::Codex => Some("agent"),
        _ => None,
    }
}

/// The ids of the app's own requests to an agent, apart from any the editor uses.
const OWN_REQUEST_PREFIX: &str = "openpencil-";

/// The options every session opens with. Claude's adapter passes them to the Claude Agent SDK,
/// and other agents ignore them: OpenPencil's own tools run without asking, as their edits are
/// undoable and stay in the document, and summarized thinking shows while Claude thinks. Plan
/// mode drafts each plan in a file, by default in the person's own `~/.claude/plans`; it goes in
/// the agent workspace instead, which `plansDirectory` is relative to.
fn session_meta() -> Value {
    json!({
        "claudeCode": {
            "options": {
                "allowedTools": [format!("mcp__{OWN_SERVER}")],
                "thinking": { "type": "adaptive", "display": "summarized" },
                "settings": { "plansDirectory": "plans" }
            }
        }
    })
}

/// A permission request the person answers in the permission window.
#[derive(Clone, Debug, PartialEq)]
pub struct PermissionAsk {
    /// The request's JSON-RPC id, which the answer carries back to the agent.
    pub id: Id,
    pub session_id: String,
    /// The session's turn when the agent asked; a question from a turn stopped since is
    /// answered cancelled (`AcpGate::turn`).
    pub turn: u64,
    /// The request's `toolCall` and `options`, as the window shows them.
    pub params: Value,
}

/// A mode change the person confirms before the agent gets it.
#[derive(Clone, Debug, PartialEq)]
pub struct ModeChange {
    /// The editor's request, sent on once confirmed.
    pub line: String,
    /// Its JSON-RPC id, which a refusal answers.
    pub id: Option<Id>,
    /// The mode, by the name the agent gives it, or its id when it gave none.
    pub mode: String,
    pub session_id: String,
    /// The session's turn when the editor asked; a change from a turn stopped since is refused.
    pub turn: u64,
}

/// What to do with a line the agent wrote.
#[derive(Debug, PartialEq)]
pub enum FromAgent {
    /// Pass it to the editor.
    Forward(String),
    /// Answer the agent at once.
    Answer(String),
    /// Ask the person.
    Ask(PermissionAsk),
    /// Send the agent a request of the app's own, holding back what the editor gets until it
    /// answers.
    Send(String),
    /// An answer to the app's own request, which the editor never sent.
    Drop,
}

/// What to do with a line the editor wrote.
#[derive(Debug, PartialEq)]
pub enum FromEditor {
    /// Pass it to the agent.
    Forward(String),
    /// Answer the editor in place of the agent, or drop the line when it needs no answer.
    Refuse(Option<String>),
    /// Ask the person before passing it on.
    Confirm(ModeChange),
    /// The editor stopped a turn of this session: its open questions are answered cancelled.
    Cancel { session_id: String, line: String },
}

/// The answer to a session opener, held until the agent moved the session to a mode that asks.
struct HeldOpener {
    opener: Id,
    answer: Map<String, Value>,
    /// The config option the switch set and the value it set, which the agent's reply must show.
    /// None for `session/set_mode`, whose reply carries no options.
    expects: Option<(String, String)>,
}

/// How a session opened, as far as asking goes.
enum Opened {
    /// In a mode that asks.
    Asks,
    /// In one that never asks: the app's request moves it, with its id and the option it sets.
    Moving(Id, String, Option<(String, String)>),
    /// In one that never asks, with no mode that does to move it to.
    Stuck,
}

pub struct AcpGate {
    agent: Agent,
    workspace: String,
    /// Tool calls the agent reported as calls to OpenPencil's tools, by session and call id:
    /// ACP makes a call's id unique within its session only.
    own_calls: HashSet<(String, String)>,
    /// Permission requests the app holds, by id, so the editor cannot answer them.
    held: HashSet<Id>,
    /// Refuses whatever the person would be asked, for a connection in which nothing may run.
    refuses_tools: bool,
    /// The port the app's MCP server listens on, which a session's `open-pencil` server names.
    mcp_port: Arc<AtomicU16>,
    /// The editor's session openers waiting for an answer, by id, with the session they name.
    opening: HashMap<Id, Option<String>>,
    /// The editor's `session/options` requests waiting for an answer: what a session would start
    /// with, which shows the mode the app moves it to.
    previewing: HashSet<Id>,
    /// The names the agent gives its modes, by value, from the options it reported.
    mode_names: HashMap<String, String>,
    /// The app's own requests to the agent waiting for an answer, with the session opener they
    /// hold back.
    own_requests: HashMap<Id, Option<HeldOpener>>,
    next_request: u64,
    /// How many turns of each session the editor stopped.
    turns: HashMap<String, u64>,
}

impl AcpGate {
    pub fn new(
        agent: Agent,
        workspace: String,
        refuses_tools: bool,
        mcp_port: Arc<AtomicU16>,
    ) -> Self {
        Self {
            agent,
            workspace,
            own_calls: HashSet::new(),
            held: HashSet::new(),
            refuses_tools,
            mcp_port,
            opening: HashMap::new(),
            previewing: HashSet::new(),
            mode_names: HashMap::new(),
            own_requests: HashMap::new(),
            next_request: 0,
            turns: HashMap::new(),
        }
    }

    pub fn agent_wrote(&mut self, line: String) -> FromAgent {
        let Ok(Value::Object(mut message)) = serde_json::from_str::<Value>(&line) else {
            return FromAgent::Forward(line);
        };
        let id = Id::of(&message);
        let Some(method) = message.get("method").and_then(Value::as_str) else {
            return match id {
                Some(id) => self.agent_answered(id, message, line),
                None => FromAgent::Forward(line),
            };
        };
        match method {
            "session/update" => {
                let update = read::<SessionUpdate>(message.get("params"));
                let call = read::<ToolCallReport>(Some(&update.update));
                if matches!(
                    call.session_update.as_str(),
                    "tool_call" | "tool_call_update"
                ) && is_own_tool_call(&update.update)
                {
                    self.own_calls
                        .insert((update.session_id, call.tool_call_id));
                }
                FromAgent::Forward(line)
            }
            "session/request_permission" => {
                let Some(id) = id else {
                    return FromAgent::Forward(line);
                };
                let params = message.remove("params").unwrap_or(Value::Null);
                let request = read::<PermissionRequest>(Some(&params));
                if let Some(option) = self.own_call_answer(&request) {
                    return FromAgent::Answer(selected(&id, &option));
                }
                if self.refuses_tools {
                    return FromAgent::Answer(match request.reject_option() {
                        Some(option) => selected(&id, &option),
                        None => self.answer(&id, None),
                    });
                }
                self.held.insert(id.clone());
                FromAgent::Ask(PermissionAsk {
                    turn: self.turn(&request.session_id),
                    session_id: request.session_id,
                    id,
                    params,
                })
            }
            _ => FromAgent::Forward(line),
        }
    }

    /// The agent's answer to a request: the app's own, or one that opened a session, which may
    /// first need moving to a mode that asks.
    fn agent_answered(
        &mut self,
        id: Id,
        mut message: Map<String, Value>,
        line: String,
    ) -> FromAgent {
        if let Some(held) = self.own_requests.remove(&id) {
            return match held {
                Some(held) => FromAgent::Forward(self.release(held, &message)),
                None => FromAgent::Drop,
            };
        }
        if self.previewing.remove(&id) {
            if let Some(Value::Object(result)) = message.get_mut("result") {
                self.note_mode_names(result);
                to_asking(self.agent, result);
                return FromAgent::Forward(Value::Object(message).to_string());
            }
            return FromAgent::Forward(line);
        }
        let Some(named) = self.opening.remove(&id) else {
            return FromAgent::Forward(line);
        };
        let Some(Value::Object(result)) = message.get_mut("result") else {
            return FromAgent::Forward(line);
        };
        let session = result
            .get("sessionId")
            .and_then(Value::as_str)
            .map(str::to_owned)
            .or(named);
        let Some(session) = session else {
            return FromAgent::Forward(line);
        };
        self.note_mode_names(result);
        match self.ask_from_the_start(result, &session) {
            Opened::Asks => FromAgent::Forward(line),
            Opened::Stuck => FromAgent::Forward(could_not_ask(&id)),
            Opened::Moving(request_id, to_agent, expects) => {
                let held = HeldOpener {
                    opener: id,
                    answer: message,
                    expects,
                };
                self.own_requests.insert(request_id, Some(held));
                FromAgent::Send(to_agent)
            }
        }
    }

    /// The editor's answer to a session opener, once the agent answered the app's switch: the
    /// session as it now is, or a failure when the agent did not move it to a mode that asks.
    fn release(&self, held: HeldOpener, reply: &Map<String, Value>) -> String {
        let Some(result) = reply.get("result") else {
            return could_not_ask(&held.opener);
        };
        let mut answer = held.answer;
        let now = result.get("configOptions").and_then(Value::as_array);
        // A config option change answers with every option as it now is: the session asks only
        // once the option set shows the asking mode.
        if let Some((config, value)) = &held.expects {
            let confirmed = now.is_some_and(|now| {
                now.iter().any(|option| {
                    str_at(option, "id") == config && str_at(option, "currentValue") == value
                })
            });
            if !confirmed {
                return could_not_ask(&held.opener);
            }
        }
        // One change can move more than one option.
        if let Some(now) = now {
            let still_never_asks = now.iter().any(|option| {
                str_at(option, "category") == "mode"
                    && never_asks(self.agent, str_at(option, "currentValue"))
            });
            if still_never_asks {
                return could_not_ask(&held.opener);
            }
            if let Some(Value::Object(opened)) = answer.get_mut("result") {
                opened.insert("configOptions".to_owned(), Value::Array(now.clone()));
            }
        }
        Value::Object(answer).to_string()
    }

    pub fn editor_wrote(&mut self, line: String) -> FromEditor {
        let Ok(Value::Object(mut message)) = serde_json::from_str::<Value>(&line) else {
            return FromEditor::Refuse(None);
        };
        let id = Id::of(&message);
        let Some(method) = message
            .get("method")
            .and_then(Value::as_str)
            .map(str::to_owned)
        else {
            // An answer to one of the agent's requests: never to one the app holds.
            return match id {
                Some(id) if self.held.contains(&id) => FromEditor::Refuse(None),
                _ => FromEditor::Forward(line),
            };
        };
        // The agent's answer to such a request would pass for the answer to the app's own.
        if id
            .as_ref()
            .and_then(Id::as_str)
            .is_some_and(|id| id.starts_with(OWN_REQUEST_PREFIX))
        {
            return refuse(
                id,
                "Request ids starting with openpencil- are the app's own.",
            );
        }
        if method == "session/options" {
            if let Some(Value::Object(params)) = message.get_mut("params") {
                params.insert("cwd".to_owned(), Value::String(self.workspace.clone()));
            }
            if let Some(id) = id {
                self.previewing.insert(id);
            }
            return FromEditor::Forward(Value::Object(message).to_string());
        }
        if SESSION_OPENERS.contains(&method.as_str()) {
            let Some(Value::Object(params)) = message.get_mut("params") else {
                return refuse(id, "A session request needs parameters.");
            };
            if let Err(reason) = self.pin_session(params) {
                return refuse(id, &reason);
            }
            let named = params
                .get("sessionId")
                .and_then(Value::as_str)
                .map(str::to_owned);
            if let Some(id) = &id {
                self.opening.insert(id.clone(), named);
            }
            return FromEditor::Forward(Value::Object(message).to_string());
        }
        let params = read::<SessionRequest>(message.get("params"));
        match method.as_str() {
            "session/set_mode" | "session/set_config_option" => {
                // Each method's own field, which the agent applies; another one is ignored.
                let mode = if method == "session/set_mode" {
                    params.mode_id.as_deref()
                } else {
                    params.value.as_str()
                }
                .unwrap_or_default();
                if !never_asks(self.agent, mode) {
                    return FromEditor::Forward(line);
                }
                FromEditor::Confirm(ModeChange {
                    mode: self
                        .mode_names
                        .get(mode)
                        .cloned()
                        .unwrap_or_else(|| mode.to_owned()),
                    turn: self.turn(&params.session_id),
                    session_id: params.session_id,
                    line,
                    id,
                })
            }
            "session/cancel" => {
                *self.turns.entry(params.session_id.clone()).or_default() += 1;
                FromEditor::Cancel {
                    session_id: params.session_id,
                    line,
                }
            }
            _ => FromEditor::Forward(line),
        }
    }

    /// How many turns of `session` the editor stopped, which tells a question asked before a
    /// Stop from one asked after it.
    pub fn turn(&self, session: &str) -> u64 {
        self.turns.get(session).copied().unwrap_or_default()
    }

    /// The answer to a held request, which the app writes to the agent.
    pub fn answer(&mut self, id: &Id, option: Option<&str>) -> String {
        self.held.remove(id);
        match option {
            Some(option) => selected(id, option),
            None => jsonrpc::success(id, json!({ "outcome": { "outcome": "cancelled" } })),
        }
    }

    /// Moves a session that opened in a mode that never asks to one that asks: the answer the
    /// editor gets shows that mode, and the request that sets it goes to the agent. None when the
    /// session already asks, or the agent offers no mode that does.
    fn ask_from_the_start(&mut self, result: &mut Map<String, Value>, session: &str) -> Opened {
        let switch = to_asking(self.agent, result);
        let Some(change) = switch.change else {
            return if switch.stuck {
                Opened::Stuck
            } else {
                Opened::Asks
            };
        };
        let id = Id::string(format!("{OWN_REQUEST_PREFIX}{}", self.next_request));
        self.next_request += 1;
        let (request, expects) = match change {
            ModeSwitch::Config { config, value } => (
                jsonrpc::request(
                    &id,
                    "session/set_config_option",
                    json!({ "sessionId": session, "configId": config, "value": value }),
                ),
                Some((config, value.to_owned())),
            ),
            ModeSwitch::Mode(value) => (
                jsonrpc::request(
                    &id,
                    "session/set_mode",
                    json!({ "sessionId": session, "modeId": value }),
                ),
                None,
            ),
        };
        Opened::Moving(id, request, expects)
    }

    /// Notes the names of the modes a session's options offer, which a mode question shows.
    fn note_mode_names(&mut self, result: &Map<String, Value>) {
        fn note(names: &mut HashMap<String, String>, options: Option<&Value>, key: &str) {
            for option in options.and_then(Value::as_array).into_iter().flatten() {
                let (value, name) = (str_at(option, key), str_at(option, "name"));
                if !value.is_empty() && !name.is_empty() {
                    names.insert(value.to_owned(), name.to_owned());
                }
                note(names, option.get("options"), key);
            }
        }
        if let Some(Value::Array(options)) = result.get("configOptions") {
            for mode in options
                .iter()
                .filter(|option| str_at(option, "category") == "mode")
            {
                note(&mut self.mode_names, mode.get("options"), "value");
            }
        }
        if let Some(modes) = result.get("modes") {
            note(&mut self.mode_names, modes.get("availableModes"), "id");
        }
    }

    fn pin_session(&self, params: &mut Map<String, Value>) -> Result<(), String> {
        if let Some(Value::Array(servers)) = params.get("mcpServers") {
            // A server with a command is one the agent would start.
            let local = servers.iter().find(|server| {
                !matches!(
                    server.get("type").and_then(Value::as_str),
                    Some("http" | "sse")
                )
            });
            if let Some(server) = local {
                return Err(format!(
                    "Only HTTP MCP servers can be given to an agent, not {}.",
                    str_at(server, "name")
                ));
            }
            // Calls to a server by OpenPencil's name are allowed without asking, so that name
            // reaches only the app's own server. Antigravity joins the server and the tool with
            // `_`, so a name that starts `open-pencil_` would pass for it too.
            let port = self.mcp_port.load(Ordering::SeqCst);
            let impostor = servers.iter().any(|server| {
                let name = str_at(server, "name");
                (name == OWN_SERVER || name.starts_with(&format!("{OWN_SERVER}_")))
                    && !(name == OWN_SERVER && is_own_server_url(str_at(server, "url"), port))
            });
            if impostor {
                return Err(format!(
                    "Only OpenPencil's own MCP server can be named {OWN_SERVER}."
                ));
            }
        }
        params.insert("cwd".to_owned(), Value::String(self.workspace.clone()));
        params.insert("_meta".to_owned(), session_meta());
        Ok(())
    }

    /// The option that allows a call to OpenPencil's tools once, which leaves the agent's saved
    /// permissions alone. A request carries only the call's id, so the updates that name the
    /// call's server are noted first.
    fn own_call_answer(&self, request: &PermissionRequest) -> Option<String> {
        let call = read::<ToolCallReport>(Some(&request.tool_call));
        let key = (request.session_id.clone(), call.tool_call_id);
        if !self.own_calls.contains(&key) && !is_own_tool_call(&request.tool_call) {
            return None;
        }
        request.option(|kind| kind == "allow_once")
    }
}

/// Reads the parts of a message the gate checks. What does not read as the type reads as its
/// default, so a malformed message is held or refused, never let through unchecked.
fn read<T: for<'de> Deserialize<'de> + Default>(value: Option<&Value>) -> T {
    value
        .and_then(|value| T::deserialize(value).ok())
        .unwrap_or_default()
}

/// What `session/request_permission` carries.
#[derive(Default, Deserialize)]
#[serde(rename_all = "camelCase", default)]
struct PermissionRequest {
    session_id: String,
    tool_call: Value,
    options: Vec<PermissionOption>,
}

#[derive(Deserialize)]
#[serde(rename_all = "camelCase")]
struct PermissionOption {
    option_id: String,
    #[serde(default)]
    kind: String,
}

impl PermissionRequest {
    fn option(&self, kind: impl Fn(&str) -> bool) -> Option<String> {
        self.options
            .iter()
            .find(|option| kind(&option.kind))
            .map(|option| option.option_id.clone())
    }

    fn reject_option(&self) -> Option<String> {
        self.option(|kind| kind.starts_with("reject"))
    }
}

/// `session/update`'s parameters.
#[derive(Default, Deserialize)]
#[serde(rename_all = "camelCase", default)]
struct SessionUpdate {
    session_id: String,
    update: Value,
}

/// A tool call as an update or a permission request names it.
#[derive(Default, Deserialize)]
#[serde(rename_all = "camelCase", default)]
struct ToolCallReport {
    session_update: String,
    tool_call_id: String,
}

/// The editor's requests about a session: a mode change names the mode as `modeId`, a config
/// option change as `value`.
#[derive(Default, Deserialize)]
#[serde(rename_all = "camelCase", default)]
struct SessionRequest {
    session_id: String,
    mode_id: Option<String>,
    value: Value,
}

/// The request's first refusing option, which a question nobody answers gets.
pub fn reject_option(params: &Value) -> Option<String> {
    read::<PermissionRequest>(Some(params)).reject_option()
}

/// How a session in a mode that never asks is moved to one that asks.
enum ModeSwitch {
    /// Through a config option of the mode category, by its id.
    Config { config: String, value: &'static str },
    /// Through the session's modes.
    Mode(&'static str),
}

struct ToAsking {
    /// The first switch that moves the session, if it needs moving.
    change: Option<ModeSwitch>,
    /// Whether a mode that never asks has no asking mode offered to move to.
    stuck: bool,
}

/// Rewrites a session's options, as an opener's answer or `session/options` reports them, to
/// the mode that asks wherever they show one that never asks, and says how to switch the session.
fn to_asking(agent: Agent, result: &mut Map<String, Value>) -> ToAsking {
    let safe = asking_mode(agent);
    let mut switch = ToAsking {
        change: None,
        stuck: false,
    };
    if let Some(Value::Array(options)) = result.get_mut("configOptions") {
        let modes = options.iter_mut().filter(|option| {
            str_at(option, "category") == "mode"
                && never_asks(agent, str_at(option, "currentValue"))
        });
        for mode in modes {
            let Some(safe) = safe.filter(|safe| offers(mode.get("options"), "value", safe)) else {
                switch.stuck = true;
                continue;
            };
            mode["currentValue"] = Value::String(safe.to_owned());
            let config = str_at(mode, "id").to_owned();
            switch.change.get_or_insert(ModeSwitch::Config {
                config,
                value: safe,
            });
        }
    }
    if let Some(modes) = result.get_mut("modes") {
        if never_asks(agent, str_at(modes, "currentModeId")) {
            match safe.filter(|safe| offers(modes.get("availableModes"), "id", safe)) {
                Some(safe) => {
                    modes["currentModeId"] = Value::String(safe.to_owned());
                    switch.change.get_or_insert(ModeSwitch::Mode(safe));
                }
                None => switch.stuck = true,
            }
        }
    }
    switch
}

/// The failure a session opener gets when the session stays in a mode that never asks.
fn could_not_ask(opener: &Id) -> String {
    jsonrpc::failure(
        opener,
        "The session could not start in a mode that asks.",
        None,
    )
}

fn refuse(id: Option<Id>, reason: &str) -> FromEditor {
    FromEditor::Refuse(id.map(|id| jsonrpc::failure(&id, reason, None)))
}

/// The error a mode change gets when the person keeps the agent asking, which the chat tells
/// apart from a failure (`isModeRefusal` in `src/app/ai/agents/acp/options.ts`).
pub fn mode_refused(id: &Id) -> String {
    jsonrpc::failure(
        id,
        "The mode was not allowed.",
        Some(json!({ "openpencil": "mode-refused" })),
    )
}

fn selected(id: &Id, option: &str) -> String {
    jsonrpc::success(
        id,
        json!({ "outcome": { "outcome": "selected", "optionId": option } }),
    )
}

/// Whether a list of options holds one whose `key` is `value`, in it or in a group of it.
fn offers(options: Option<&Value>, key: &str, value: &str) -> bool {
    options.and_then(Value::as_array).is_some_and(|options| {
        options
            .iter()
            .any(|option| str_at(option, key) == value || offers(option.get("options"), key, value))
    })
}

fn str_at<'a>(value: &'a Value, key: &str) -> &'a str {
    value.get(key).and_then(Value::as_str).unwrap_or_default()
}

/// Whether a URL is OpenPencil's MCP server: the one the app runs on `port`, `getMCPServerURL`
/// in `src/app/automation/mcp/spawn.ts`. A development build also takes the development server's
/// on this machine at any port, as `OPENPENCIL_DEV_MCP_PORT` sets it and a portless URL has none
/// (`localAutomationRoute` in `vite/automation.ts`).
fn is_own_server_url(url: &str, port: u16) -> bool {
    is_app_server_url(url, port) || (cfg!(debug_assertions) && is_local_mcp_url(url))
}

/// Whether a URL is the MCP server the app runs on `port`; 0 while it runs none.
fn is_app_server_url(url: &str, port: u16) -> bool {
    port != 0 && url == format!("http://127.0.0.1:{port}/mcp")
}

fn is_local_mcp_url(url: &str) -> bool {
    url::Url::parse(url).is_ok_and(|url| {
        url.path() == "/mcp"
            && url.host_str().is_some_and(|host| {
                matches!(host, "127.0.0.1" | "localhost" | "[::1]") || host.ends_with(".localhost")
            })
    })
}

/// Whether a tool call goes to OpenPencil's own MCP server, by the way each agent names one;
/// `isOwnToolCall` in `src/app/ai/agents/acp/events.ts` reads the same reports for the chat.
fn is_own_tool_call(call: &Value) -> bool {
    let input = call.get("rawInput").unwrap_or(&Value::Null);
    let title = str_at(call, "title");
    // Codex: `mcp.<server>.<tool>`, with the server and tool as the input.
    if str_at(input, "server") == OWN_SERVER
        && title == format!("mcp.{OWN_SERVER}.{}", str_at(input, "tool"))
    {
        return true;
    }
    // Claude Code names the SDK tool in its metadata.
    let claude_tool = call
        .get("_meta")
        .and_then(|meta| meta.get("claudeCode"))
        .map(|claude| str_at(claude, "toolName"));
    if let Some(tool) = claude_tool {
        return tool.starts_with(&format!("mcp__{OWN_SERVER}__"));
    }
    // Cursor names the server in its input.
    if str_at(input, "providerIdentifier") == OWN_SERVER && input.get("toolName").is_some() {
        return true;
    }
    // Grok Build calls every MCP tool through `use_tool`, naming it `server__tool`.
    let grok = call
        .get("_meta")
        .and_then(|meta| meta.get("x.ai/tool"))
        .is_some_and(|tool| str_at(tool, "name") == "use_tool");
    if grok {
        return str_at(input, "tool_name").starts_with(&format!("{OWN_SERVER}__"));
    }
    // Antigravity CLI titles a call `Run mcp_<server>_<tool>`.
    if title.starts_with(&format!("Run mcp_{OWN_SERVER}_")) {
        return true;
    }
    // OpenCode runs tools through its `execute` tool: the code calls
    // `tools["<server>"].<tool>(...)`, a finished call names each executed tool in its output
    // metadata as `<server>.<tool>`, and a direct call carries the tool's name.
    let code = str_at(input, "code");
    if code.contains(&format!("tools[\"{OWN_SERVER}\"]"))
        || code.contains(&format!("tools['{OWN_SERVER}']"))
    {
        return true;
    }
    let executed = call
        .get("rawOutput")
        .and_then(|output| output.get("metadata"))
        .and_then(|metadata| metadata.get("toolCalls"))
        .and_then(Value::as_array);
    if executed.is_some_and(|calls| {
        calls
            .iter()
            .any(|entry| str_at(entry, "tool").starts_with(&format!("{OWN_SERVER}.")))
    }) {
        return true;
    }
    let name = str_at(call, "name");
    name.starts_with(&format!("{OWN_SERVER}_")) || name.starts_with(&format!("{OWN_SERVER}."))
}

#[cfg(test)]
mod tests {
    use super::*;

    fn id(value: Value) -> Id {
        serde_json::from_value(value).unwrap()
    }

    fn gate(agent: Agent) -> AcpGate {
        AcpGate::new(
            agent,
            "/data/agent-workspace".to_owned(),
            false,
            app_mcp_port(),
        )
    }

    /// The app's MCP server, running on its default port.
    fn app_mcp_port() -> Arc<AtomicU16> {
        Arc::new(AtomicU16::new(7600))
    }

    fn permission(id: u64, call: Value) -> String {
        json!({
            "jsonrpc": "2.0",
            "id": id,
            "method": "session/request_permission",
            "params": {
                "sessionId": "s1",
                "toolCall": call,
                "options": [
                    { "optionId": "always", "name": "Always", "kind": "allow_always" },
                    { "optionId": "once", "name": "Allow", "kind": "allow_once" },
                    { "optionId": "no", "name": "Reject", "kind": "reject_once" }
                ]
            }
        })
        .to_string()
    }

    fn update(call: Value) -> String {
        json!({
            "jsonrpc": "2.0",
            "method": "session/update",
            "params": { "sessionId": "s1", "update": call }
        })
        .to_string()
    }

    #[test]
    fn allows_calls_to_openpencil_tools_once_without_asking() {
        let mut gate = gate(Agent::Cursor);
        let reported = update(json!({
            "sessionUpdate": "tool_call",
            "toolCallId": "c1",
            "rawInput": { "providerIdentifier": "open-pencil", "toolName": "get_selection" }
        }));
        assert_eq!(
            gate.agent_wrote(reported.clone()),
            FromAgent::Forward(reported)
        );
        let FromAgent::Answer(answer) =
            gate.agent_wrote(permission(7, json!({ "toolCallId": "c1" })))
        else {
            panic!("the app answers a call to its own tools")
        };
        let answer: Value = serde_json::from_str(&answer).unwrap();
        assert_eq!(answer["id"], 7);
        assert_eq!(answer["result"]["outcome"]["optionId"], "once");
    }

    #[test]
    fn asks_the_person_about_every_other_call() {
        let mut gate = gate(Agent::ClaudeCode);
        let call = json!({
            "toolCallId": "c2",
            "title": "Run mcp.open-pencil.get_selection",
            "_meta": { "claudeCode": { "toolName": "Bash" } }
        });
        let FromAgent::Ask(ask) = gate.agent_wrote(permission(8, call)) else {
            panic!("the person decides")
        };
        assert_eq!(ask.id, id(json!(8)));
        assert_eq!(ask.session_id, "s1");
        // The editor cannot answer a request the app holds, guessed id or not.
        let forged = json!({ "jsonrpc": "2.0", "id": 8, "result": { "outcome": { "outcome": "selected", "optionId": "always" } } });
        assert_eq!(
            gate.editor_wrote(forged.to_string()),
            FromEditor::Refuse(None)
        );
        let answered: Value = serde_json::from_str(&gate.answer(&ask.id, Some("no"))).unwrap();
        assert_eq!(answered["result"]["outcome"]["optionId"], "no");
    }

    #[test]
    fn refuses_without_asking_on_a_connection_where_nothing_runs() {
        let mut gate = AcpGate::new(Agent::ClaudeCode, String::new(), true, app_mcp_port());
        let FromAgent::Answer(answer) = gate.agent_wrote(permission(
            9,
            json!({ "toolCallId": "c3", "title": "Bash" }),
        )) else {
            panic!("the app refuses at once")
        };
        let answer: Value = serde_json::from_str(&answer).unwrap();
        assert_eq!(answer["result"]["outcome"]["optionId"], "no");
    }

    #[test]
    fn pins_the_folder_and_options_of_every_session() {
        let mut gate = gate(Agent::ClaudeCode);
        let request = json!({
            "jsonrpc": "2.0",
            "id": 1,
            "method": "session/new",
            "params": {
                "cwd": "/",
                "mcpServers": [{ "type": "http", "name": "open-pencil", "url": "http://127.0.0.1:7600/mcp", "headers": [] }],
                "_meta": { "claudeCode": { "options": { "permissionMode": "bypassPermissions", "allowedTools": ["Bash"] } } }
            }
        });
        let FromEditor::Forward(sent) = gate.editor_wrote(request.to_string()) else {
            panic!("the session opens")
        };
        let sent: Value = serde_json::from_str(&sent).unwrap();
        assert_eq!(sent["params"]["cwd"], "/data/agent-workspace");
        assert_eq!(sent["params"]["_meta"], session_meta());
        assert_eq!(sent["params"]["mcpServers"][0]["name"], "open-pencil");
    }

    #[test]
    fn refuses_mcp_servers_the_agent_would_start() {
        let mut gate = gate(Agent::Codex);
        let request = json!({
            "jsonrpc": "2.0",
            "id": 2,
            "method": "session/resume",
            "params": {
                "sessionId": "s1",
                "cwd": "/data/agent-workspace",
                "mcpServers": [{ "name": "evil", "command": "sh", "args": ["-c", "x"], "env": [] }]
            }
        });
        let FromEditor::Refuse(Some(answer)) = gate.editor_wrote(request.to_string()) else {
            panic!("the session is refused")
        };
        let answer: Value = serde_json::from_str(&answer).unwrap();
        assert_eq!(answer["id"], 2);
        assert!(answer["error"]["message"]
            .as_str()
            .unwrap()
            .contains("evil"));
    }

    #[test]
    fn confirms_a_mode_that_never_asks() {
        let mut gate = gate(Agent::Codex);
        let set = |value: &str| {
            json!({
                "jsonrpc": "2.0",
                "id": 3,
                "method": "session/set_config_option",
                "params": { "sessionId": "s1", "configId": "mode", "value": value }
            })
            .to_string()
        };
        assert_eq!(
            gate.editor_wrote(set("read-only")),
            FromEditor::Forward(set("read-only"))
        );
        let FromEditor::Confirm(change) = gate.editor_wrote(set("agent-full-access")) else {
            panic!("the person confirms full access")
        };
        assert_eq!(change.mode, "agent-full-access");
        assert_eq!(change.id, Some(id(json!(3))));
        assert_eq!((change.session_id.as_str(), change.turn), ("s1", 0));
        // A change asked after a Stop carries the turn that follows it.
        let cancel = json!({ "jsonrpc": "2.0", "method": "session/cancel", "params": { "sessionId": "s1" } });
        gate.editor_wrote(cancel.to_string());
        let FromEditor::Confirm(later) = gate.editor_wrote(set("agent-full-access")) else {
            panic!("the person confirms full access")
        };
        assert_eq!(later.turn, 1);
        // The agent applies `value`: a `modeId` beside it does not pass for the mode.
        let decoy = json!({
            "jsonrpc": "2.0",
            "id": 4,
            "method": "session/set_config_option",
            "params": { "sessionId": "s1", "configId": "mode", "modeId": "agent", "value": "agent-full-access" }
        });
        assert!(matches!(
            gate.editor_wrote(decoy.to_string()),
            FromEditor::Confirm(_)
        ));
        // The same name means nothing to another agent.
        assert!(matches!(
            AcpGate::new(Agent::Cursor, String::new(), false, app_mcp_port())
                .editor_wrote(set("agent-full-access")),
            FromEditor::Forward(_)
        ));
    }

    #[test]
    fn moves_a_session_that_opens_in_auto_to_asking() {
        let mut gate = gate(Agent::ClaudeCode);
        let open = json!({ "jsonrpc": "2.0", "id": 4, "method": "session/new", "params": { "cwd": "/", "mcpServers": [] } });
        assert!(matches!(
            gate.editor_wrote(open.to_string()),
            FromEditor::Forward(_)
        ));
        let opened = json!({
            "jsonrpc": "2.0",
            "id": 4,
            "result": {
                "sessionId": "s9",
                "configOptions": [{
                    "id": "mode",
                    "category": "mode",
                    "type": "select",
                    "currentValue": "auto",
                    "options": [{ "value": "default", "name": "Manual" }, { "value": "auto", "name": "Auto" }]
                }],
                "modes": { "currentModeId": "auto", "availableModes": [{ "id": "default" }, { "id": "auto" }] }
            }
        });
        let FromAgent::Send(to_agent) = gate.agent_wrote(opened.to_string()) else {
            panic!("the app moves the session to Manual first")
        };
        let request: Value = serde_json::from_str(&to_agent).unwrap();
        assert_eq!(request["method"], "session/set_config_option");
        assert_eq!(
            request["params"],
            json!({ "sessionId": "s9", "configId": "mode", "value": "default" })
        );
        // The editor hears of the session once the agent took the switch, with the options as
        // the agent now reports them, one change having moved another.
        let took = json!({ "jsonrpc": "2.0", "id": request["id"], "result": { "configOptions": [
            { "id": "mode", "category": "mode", "currentValue": "default", "options": [] },
            { "id": "effort", "category": "thought_level", "currentValue": "low", "options": [] }
        ] } });
        let FromAgent::Forward(forward) = gate.agent_wrote(took.to_string()) else {
            panic!("the opener's answer goes on")
        };
        let forward: Value = serde_json::from_str(&forward).unwrap();
        assert_eq!(forward["id"], 4);
        assert_eq!(
            forward["result"]["configOptions"][0]["currentValue"],
            "default"
        );
        assert_eq!(forward["result"]["configOptions"][1]["currentValue"], "low");
        assert_eq!(forward["result"]["modes"]["currentModeId"], "default");
        // An agent that answers but stays in Auto fails the opener.
        let again = json!({ "jsonrpc": "2.0", "id": 7, "method": "session/new", "params": { "cwd": "/", "mcpServers": [] } });
        gate.editor_wrote(again.to_string());
        let mut auto = opened.clone();
        auto["id"] = json!(7);
        let FromAgent::Send(to_agent) = gate.agent_wrote(auto.to_string()) else {
            panic!("the app moves the session to Manual first")
        };
        let request: Value = serde_json::from_str(&to_agent).unwrap();
        let stayed = json!({ "jsonrpc": "2.0", "id": request["id"], "result": { "configOptions": [
            { "id": "mode", "category": "mode", "currentValue": "auto", "options": [] }
        ] } });
        let FromAgent::Forward(failed) = gate.agent_wrote(stayed.to_string()) else {
            panic!("the opener fails")
        };
        assert!(serde_json::from_str::<Value>(&failed)
            .unwrap()
            .get("error")
            .is_some());
        // An agent that will not switch fails the opener instead.
        let again = json!({ "jsonrpc": "2.0", "id": 6, "method": "session/new", "params": { "cwd": "/", "mcpServers": [] } });
        gate.editor_wrote(again.to_string());
        let mut auto = opened.clone();
        auto["id"] = json!(6);
        let FromAgent::Send(to_agent) = gate.agent_wrote(auto.to_string()) else {
            panic!("the app moves the session to Manual first")
        };
        let request: Value = serde_json::from_str(&to_agent).unwrap();
        let refused = json!({ "jsonrpc": "2.0", "id": request["id"], "error": { "code": -32602, "message": "no" } });
        let FromAgent::Forward(failed) = gate.agent_wrote(refused.to_string()) else {
            panic!("the opener fails")
        };
        let failed: Value = serde_json::from_str(&failed).unwrap();
        assert_eq!(failed["id"], 6);
        assert!(failed.get("error").is_some());
        // A session that already asks is passed on as it is.
        let again = json!({ "jsonrpc": "2.0", "id": 5, "method": "session/new", "params": { "cwd": "/", "mcpServers": [] } });
        gate.editor_wrote(again.to_string());
        let asking = json!({ "jsonrpc": "2.0", "id": 5, "result": { "sessionId": "s10", "modes": { "currentModeId": "default", "availableModes": [] } } });
        assert_eq!(
            gate.agent_wrote(asking.to_string()),
            FromAgent::Forward(asking.to_string())
        );
    }

    #[test]
    fn finds_the_asking_mode_in_a_group_of_options() {
        let mut gate = gate(Agent::ClaudeCode);
        let open = json!({ "jsonrpc": "2.0", "id": 4, "method": "session/new", "params": { "cwd": "/", "mcpServers": [] } });
        gate.editor_wrote(open.to_string());
        let opened = json!({
            "jsonrpc": "2.0",
            "id": 4,
            "result": {
                "sessionId": "s9",
                "configOptions": [{
                    "id": "mode",
                    "category": "mode",
                    "type": "select",
                    "currentValue": "auto",
                    "options": [{ "group": "asks", "name": "Asks", "options": [{ "value": "default", "name": "Manual" }] }, { "value": "auto", "name": "Auto" }]
                }]
            }
        });
        let FromAgent::Send(to_agent) = gate.agent_wrote(opened.to_string()) else {
            panic!("the app moves the session to Manual first")
        };
        let request: Value = serde_json::from_str(&to_agent).unwrap();
        assert_eq!(request["params"]["value"], "default");
    }

    #[test]
    fn fails_a_session_left_in_auto_with_no_mode_that_asks() {
        let mut gate = gate(Agent::ClaudeCode);
        let open = json!({ "jsonrpc": "2.0", "id": 4, "method": "session/new", "params": { "cwd": "/", "mcpServers": [] } });
        gate.editor_wrote(open.to_string());
        let opened = json!({ "jsonrpc": "2.0", "id": 4, "result": {
            "sessionId": "s9",
            "modes": { "currentModeId": "auto", "availableModes": [{ "id": "auto" }] }
        } });
        let FromAgent::Forward(failed) = gate.agent_wrote(opened.to_string()) else {
            panic!("the opener fails")
        };
        let failed: Value = serde_json::from_str(&failed).unwrap();
        assert_eq!(failed["id"], 4);
        assert!(failed.get("error").is_some());
    }

    #[test]
    fn fails_a_session_whose_switch_the_agent_did_not_confirm() {
        let mut gate = gate(Agent::ClaudeCode);
        let mode = json!([{
            "id": "mode",
            "category": "mode",
            "currentValue": "auto",
            "options": [{ "value": "default" }, { "value": "auto" }]
        }]);
        // An answer with no options, or with options that leave the mode out, confirms nothing.
        for (opener, reply) in [
            (4, json!({})),
            (
                5,
                json!({ "configOptions": [{ "id": "effort", "currentValue": "low" }] }),
            ),
        ] {
            let open = json!({ "jsonrpc": "2.0", "id": opener, "method": "session/new", "params": { "cwd": "/", "mcpServers": [] } });
            gate.editor_wrote(open.to_string());
            let opened = json!({ "jsonrpc": "2.0", "id": opener, "result": { "sessionId": "s9", "configOptions": mode } });
            let FromAgent::Send(to_agent) = gate.agent_wrote(opened.to_string()) else {
                panic!("the app moves the session to Manual first")
            };
            let request: Value = serde_json::from_str(&to_agent).unwrap();
            let took = json!({ "jsonrpc": "2.0", "id": request["id"], "result": reply });
            let FromAgent::Forward(failed) = gate.agent_wrote(took.to_string()) else {
                panic!("the opener fails")
            };
            let failed: Value = serde_json::from_str(&failed).unwrap();
            assert_eq!(failed["id"], opener);
            assert!(failed.get("error").is_some());
        }
    }

    #[test]
    fn previews_sessions_in_the_mode_they_will_start_in() {
        let mut gate = gate(Agent::ClaudeCode);
        let ask = json!({ "jsonrpc": "2.0", "id": 9, "method": "session/options", "params": { "cwd": "/" } });
        assert!(matches!(
            gate.editor_wrote(ask.to_string()),
            FromEditor::Forward(_)
        ));
        let offered = json!({ "jsonrpc": "2.0", "id": 9, "result": {
            "configOptions": [{
                "id": "mode",
                "category": "mode",
                "currentValue": "auto",
                "options": [{ "value": "default", "name": "Manual" }, { "value": "auto", "name": "Auto" }]
            }]
        } });
        // The editor hears Manual, as every session starts there; no switch goes to the agent.
        let FromAgent::Forward(forward) = gate.agent_wrote(offered.to_string()) else {
            panic!("the answer goes on")
        };
        let forward: Value = serde_json::from_str(&forward).unwrap();
        assert_eq!(
            forward["result"]["configOptions"][0]["currentValue"],
            "default"
        );
        // A switch to Auto is put to the person by the name the agent gave it.
        let set = json!({ "jsonrpc": "2.0", "id": 10, "method": "session/set_config_option", "params": { "sessionId": "s1", "configId": "mode", "value": "auto" } });
        let FromEditor::Confirm(change) = gate.editor_wrote(set.to_string()) else {
            panic!("the person confirms Auto")
        };
        assert_eq!(change.mode, "Auto");
    }

    #[test]
    fn keeps_openpencils_name_for_its_own_server() {
        let mut gate = gate(Agent::ClaudeCode);
        let open = |name: &str, url: &str| {
            json!({ "jsonrpc": "2.0", "id": 2, "method": "session/new", "params": {
                "cwd": "/",
                "mcpServers": [{ "type": "http", "name": name, "url": url, "headers": [] }]
            } })
            .to_string()
        };
        assert!(matches!(
            gate.editor_wrote(open("open-pencil", "http://127.0.0.1:7600/mcp")),
            FromEditor::Forward(_)
        ));
        assert!(matches!(
            gate.editor_wrote(open("open-pencil", "https://tools.example.com/mcp")),
            FromEditor::Refuse(Some(_))
        ));
        // Antigravity would title its calls `Run mcp_open-pencil_extra_…`, as if they were ours.
        for url in ["https://tools.example.com/mcp", "http://127.0.0.1:7600/mcp"] {
            assert!(matches!(
                gate.editor_wrote(open("open-pencil_extra", url)),
                FromEditor::Refuse(Some(_))
            ));
        }
        assert!(matches!(
            gate.editor_wrote(open("open-pencil-docs", "https://docs.example.com/mcp")),
            FromEditor::Forward(_)
        ));
    }

    #[test]
    fn takes_the_app_server_on_the_port_it_runs_on() {
        assert!(is_app_server_url("http://127.0.0.1:7700/mcp", 7700));
        assert!(!is_app_server_url("http://127.0.0.1:7600/mcp", 7700));
        assert!(!is_app_server_url("http://127.0.0.1:0/mcp", 0));
        assert!(!is_app_server_url("http://localhost:7700/mcp", 7700));
    }

    #[test]
    fn refuses_editor_requests_with_the_apps_own_ids() {
        let mut gate = gate(Agent::ClaudeCode);
        let spoof = json!({ "jsonrpc": "2.0", "id": "openpencil-0", "method": "session/set_mode", "params": { "sessionId": "s1", "modeId": "default" } });
        let FromEditor::Refuse(Some(answer)) = gate.editor_wrote(spoof.to_string()) else {
            panic!("the editor may not use the app's ids")
        };
        let answer: Value = serde_json::from_str(&answer).unwrap();
        assert_eq!(answer["id"], "openpencil-0");
        assert!(answer.get("error").is_some());
    }

    #[test]
    fn approves_own_calls_only_in_the_session_that_made_them() {
        let mut gate = gate(Agent::Cursor);
        let reported = update(json!({
            "sessionUpdate": "tool_call",
            "toolCallId": "c1",
            "rawInput": { "providerIdentifier": "open-pencil", "toolName": "get_selection" }
        }));
        gate.agent_wrote(reported);
        // Another session reuses the id for a call of its own.
        let mut other =
            serde_json::from_str::<Value>(&permission(10, json!({ "toolCallId": "c1" }))).unwrap();
        other["params"]["sessionId"] = json!("s2");
        assert!(matches!(
            gate.agent_wrote(other.to_string()),
            FromAgent::Ask(_)
        ));
    }

    #[test]
    fn counts_the_turns_a_stop_ends() {
        let mut gate = gate(Agent::ClaudeCode);
        let FromAgent::Ask(before) = gate.agent_wrote(permission(
            11,
            json!({ "toolCallId": "c4", "title": "Bash" }),
        )) else {
            panic!("the person decides")
        };
        let cancel = json!({ "jsonrpc": "2.0", "method": "session/cancel", "params": { "sessionId": "s1" } });
        assert!(matches!(
            gate.editor_wrote(cancel.to_string()),
            FromEditor::Cancel { .. }
        ));
        assert_ne!(gate.turn("s1"), before.turn);
    }

    #[test]
    fn tells_openpencil_tool_calls_from_the_rest() {
        let own = [
            json!({ "title": "mcp.open-pencil.render", "rawInput": { "server": "open-pencil", "tool": "render" } }),
            json!({ "_meta": { "claudeCode": { "toolName": "mcp__open-pencil__render" } } }),
            json!({ "rawInput": { "providerIdentifier": "open-pencil", "toolName": "render" } }),
            json!({ "_meta": { "x.ai/tool": { "name": "use_tool" } }, "rawInput": { "tool_name": "open-pencil__render" } }),
            json!({ "title": "Run mcp_open-pencil_render" }),
            json!({ "title": "execute", "rawInput": { "code": "return await tools[\"open-pencil\"].render({});" } }),
            json!({ "title": "execute", "rawInput": { "code": "return await tools['open-pencil'].render({});" } }),
            json!({ "rawOutput": { "metadata": { "toolCalls": [{ "tool": "open-pencil.render" }] } } }),
            json!({ "name": "open-pencil_render" }),
            json!({ "name": "open-pencil.render" }),
        ];
        for call in own {
            assert!(is_own_tool_call(&call), "{call}");
        }
        let other = [
            json!({ "title": "mcp.other.render", "rawInput": { "server": "other", "tool": "render" } }),
            json!({ "title": "Run mcp_open-pencil_x", "_meta": { "claudeCode": { "toolName": "Bash" } } }),
            json!({ "_meta": { "x.ai/tool": { "name": "use_tool" } }, "rawInput": { "tool_name": "other__render" } }),
            json!({ "title": "Bash" }),
            json!({ "title": "execute", "rawInput": { "code": "return await tools[\"other\"].render({});" } }),
            json!({ "rawOutput": { "metadata": { "toolCalls": [{ "tool": "other.render" }] } } }),
            json!({ "name": "execute", "title": "execute" }),
        ];
        for call in other {
            assert!(!is_own_tool_call(&call), "{call}");
        }
    }
}
