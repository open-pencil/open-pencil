//! Host programs the app starts for the editor: ACP agents, an agent's login, package installs,
//! the MCP server, and the harness companion. The editor names one from a fixed table
//! (`program`), and talks to it through these commands; the app checks what passes between an
//! agent and the editor (`acp`, `harness`) and asks the person in a window of its own
//! (`permission`). Programs stop with the page that started them and with the app, except the
//! MCP server, which outlives a reload so its clients stay connected (`mcp`).

mod acp;
pub mod directories;
mod harness;
mod input;
mod jsonrpc;
mod lines;
mod mcp;
pub mod permission;
pub mod program;

use parking_lot::Mutex;
use std::collections::HashMap;
use std::path::PathBuf;
use std::sync::atomic::{AtomicU16, AtomicU32, Ordering};
use std::sync::Arc;
use std::time::Duration;

use serde::Serialize;
use serde_json::Value;
use tauri::ipc::Channel;
use tauri::{AppHandle, Manager, Runtime};
use tauri_plugin_shell::process::CommandEvent;
use tauri_plugin_shell::ShellExt;

use crate::capabilities::DesktopCapabilities;
use acp::{AcpGate, FromAgent, FromEditor};
use input::Input;
use lines::{Lines, Text};
use permission::{Permissions, Question, Reply};
use program::{LaunchContext, ProgramRequest, Protocol};

/// The only window that starts programs.
const EDITOR_WINDOW: &str = "main";
/// How long an agent's question waits before it is refused; `ACP_PERMISSION_TIMEOUT_MS`.
const QUESTION_TIMEOUT: Duration = Duration::from_secs(60);
/// How long the MCP server's question about a file waits for the person; the server's clients
/// wait a little longer (`PERSON_WAIT_DEADLINE_MS` in `packages/mcp/src/transport/deadlines.ts`).
const FILE_QUESTION_TIMEOUT: Duration = Duration::from_secs(10 * 60);
/// The answer that confirms a mode in the permission window.
const ALLOW_MODE: &str = "allow";

/// What a program sends the editor.
#[derive(Clone, Debug, Serialize)]
#[serde(
    tag = "type",
    rename_all = "camelCase",
    rename_all_fields = "camelCase"
)]
pub enum HostEvent {
    /// Output, with each line of a JSON-lines protocol whole and ending in `\n`.
    Stdout {
        data: String,
    },
    Stderr {
        data: String,
    },
    /// The program ended.
    Close {
        code: Option<i32>,
        signal: Option<i32>,
    },
    /// The agent waits on the person in the permission window, or no longer does; `id` tells
    /// one question from another with the same title.
    Permission {
        id: u64,
        title: String,
        waiting: bool,
    },
}

enum Gate {
    Acp(Box<AcpGate>),
    Harness,
    /// The MCP server: its questions about files go to the permission window.
    Mcp(Arc<[directories::Directory]>),
    Plain,
}

struct Running {
    child: Input,
    pid: u32,
    gate: Gate,
    /// The agent's name, which the permission window shows.
    agent: &'static str,
    events: Channel<HostEvent>,
    /// What the program wrote, and the editor, cut into lines for the gates.
    from_program: Lines,
    from_editor: Lines,
    /// Output passed on as text, which keeps a character cut between reads for the next one.
    stdout_text: Text,
    stderr_text: Text,
}

#[derive(Default)]
pub struct HostProcesses {
    next: AtomicU32,
    running: Mutex<HashMap<u32, Running>>,
    /// The MCP server the app runs: its handle, what it was started with, and its tokens.
    mcp: Mutex<Option<McpRun>>,
    /// Held across a start of the MCP server, so two starts never run two servers.
    mcp_start: tokio::sync::Mutex<()>,
    /// How many times the editor's page reloaded, so a start that spans a reload is undone.
    page: AtomicU32,
    /// The port of the MCP server recorded in `mcp`, 0 while none is; ACP sessions take only that
    /// server under OpenPencil's name.
    mcp_port: Arc<AtomicU16>,
}

struct McpRun {
    id: u32,
    request: ProgramRequest,
    tokens: mcp::McpTokens,
    port: u16,
}

impl HostProcesses {
    fn lock(&self) -> parking_lot::MutexGuard<'_, HashMap<u32, Running>> {
        self.running.lock()
    }

    /// Stops every program, as when the app quits; a reload keeps the MCP server, which the
    /// next page takes over.
    pub fn stop_all<R: Runtime>(&self, app: &AppHandle<R>, keep_mcp: bool) {
        // Counted before the table is emptied: a start that inserts after this sees the change.
        self.page.fetch_add(1, Ordering::SeqCst);
        let kept = if keep_mcp { self.mcp_id() } else { None };
        let stopped: Vec<(u32, Running)> = {
            let mut running = self.lock();
            running.extract_if(|id, _| Some(*id) != kept).collect()
        };
        for (id, running) in stopped {
            app.state::<Permissions>().ended(app, id);
            let _ = stop(&running.child, running.pid);
        }
    }
}

/// Ends a program. One blocked on a write cannot give up its handle, so it ends by its pid.
fn stop(child: &Input, pid: u32) -> Result<(), String> {
    match child.take() {
        Some(child) => child.kill().map_err(|e| e.to_string()),
        None => kill_pid(pid),
    }
}

fn kill_pid(pid: u32) -> Result<(), String> {
    #[cfg(unix)]
    let mut command = std::process::Command::new("kill");
    #[cfg(unix)]
    command.args(["-9", &pid.to_string()]);
    #[cfg(windows)]
    let mut command = std::process::Command::new("taskkill");
    #[cfg(windows)]
    command.args(["/PID", &pid.to_string(), "/T", "/F"]);
    let status = crate::system::env::use_host_env(&mut command)
        .status()
        .map_err(|e| e.to_string())?;
    if status.success() {
        Ok(())
    } else {
        Err(format!("Could not stop process {pid}: {status}"))
    }
}

/// The editor's origin, which the MCP server lets call it. A `tauri://localhost` page has an
/// opaque origin by the URL standard, which serializes as `null`, so it is spelled out.
fn editor_origin(url: &url::Url) -> String {
    match url.scheme() {
        "http" | "https" => url.origin().ascii_serialization(),
        scheme => match (url.host_str(), url.port()) {
            (Some(host), Some(port)) => format!("{scheme}://{host}:{port}"),
            (Some(host), None) => format!("{scheme}://{host}"),
            (None, _) => format!("{scheme}://"),
        },
    }
}

/// The folder agents run in, which the app creates in its data folder. Starting them in the home
/// folder would let them read its project settings and, sandboxed, write anywhere in it.
pub fn agent_workspace_dir<R: Runtime>(app: &AppHandle<R>) -> Result<PathBuf, String> {
    let dir = app
        .path()
        .app_data_dir()
        .map_err(|e| format!("Could not find the app data folder: {e}"))?
        .join("agent-workspace");
    std::fs::create_dir_all(&dir)
        .map_err(|e| format!("Could not create the agent workspace: {e}"))?;
    Ok(dir)
}

impl HostProcesses {
    fn mcp_lock(&self) -> parking_lot::MutexGuard<'_, Option<McpRun>> {
        self.mcp.lock()
    }

    fn mcp_id(&self) -> Option<u32> {
        self.mcp_lock().as_ref().map(|run| run.id)
    }

    /// Forgets the MCP server `id` once it ends, and stops trusting its port, unless a later
    /// server replaced it already.
    fn forget_mcp(&self, id: u32) {
        let mut mcp = self.mcp_lock();
        if mcp.as_ref().is_some_and(|run| run.id == id) {
            *mcp = None;
            self.mcp_port.store(0, Ordering::SeqCst);
        }
    }
}

fn from_editor<R: Runtime>(
    webview: &tauri::Webview<R>,
    capabilities: &DesktopCapabilities,
) -> Result<(), String> {
    if !capabilities.host_processes {
        return Err("This package of OpenPencil does not start other programs.".to_owned());
    }
    if webview.label() != EDITOR_WINDOW {
        return Err("Only the editor starts programs.".to_owned());
    }
    Ok(())
}

/// Starts a program from the table and returns its handle; what it sends arrives on `events`.
#[tauri::command]
#[expect(
    clippy::too_many_lines,
    reason = "each step undoes or depends on the ones before it, from the lock to the process table"
)]
pub async fn host_start<R: Runtime>(
    app: AppHandle<R>,
    webview: tauri::Webview<R>,
    capabilities: tauri::State<'_, DesktopCapabilities>,
    program: ProgramRequest,
    events: Channel<HostEvent>,
) -> Result<u32, String> {
    from_editor(&webview, &capabilities)?;
    let processes = app.state::<HostProcesses>();
    let page = processes.page.load(Ordering::SeqCst);
    let is_mcp = matches!(program, ProgramRequest::McpServer { .. });
    // Held until the server is recorded, so a second start reuses it or waits for it.
    let _starting = if is_mcp {
        Some(processes.mcp_start.lock().await)
    } else {
        None
    };
    if is_mcp {
        // A reloaded page takes over the server it left running, when nothing about it changed.
        let mcp = processes.mcp_lock();
        if let Some(run) = mcp.as_ref().filter(|run| run.request == program) {
            if let Some(process) = processes.lock().get_mut(&run.id) {
                process.events = events;
                return Ok(run.id);
            }
        }
    }
    let workspace = agent_workspace_dir(&app)?;
    let origin = editor_origin(&webview.url().map_err(|e| e.to_string())?);
    // Read for the MCP server alone, so a wrong value never keeps an agent from starting.
    let mcp_port = if is_mcp {
        std::env::var("OPENPENCIL_MCP_PORT")
            .ok()
            .map(|text| program::mcp_port(&text).map_err(|e| format!("OPENPENCIL_MCP_PORT: {e}")))
            .transpose()?
    } else {
        None
    };
    let launch = program.launch(&LaunchContext {
        workspace: &workspace,
        origin: &origin,
        mcp_port,
    })?;

    let search_path = crate::agents::path::augment_path(
        &crate::system::env::host_path(),
        &crate::agents::path::candidate_dirs(),
    );
    let cwd = launch.cwd.clone().unwrap_or_else(|| workspace.clone());
    // Found here, by its full path, so a program left in the working folder never runs in its
    // place, as `cmd` would find one there first on Windows.
    // Absolute, since a relative `PATH` entry would otherwise resolve against the program's folder.
    let executable = which::which_in(launch.program, Some(&search_path), &cwd)
        .map_err(|_| format!("{} is not installed.", launch.program))
        .and_then(|found| std::path::absolute(found).map_err(|e| e.to_string()))?;
    let tokens = if is_mcp {
        Some(mcp::McpTokens::generate()?)
    } else {
        None
    };
    if let Protocol::Mcp(_, roots) = &launch.protocol {
        directories::check(&app, roots)?;
    }
    // Only a request that can start replaces the server running now, which its clients use.
    if is_mcp {
        let previous = processes.mcp_lock().take();
        processes.mcp_port.store(0, Ordering::SeqCst);
        if let Some(run) = previous {
            if let Some(process) = processes.lock().remove(&run.id) {
                app.state::<Permissions>().ended(&app, run.id);
                let _ = stop(&process.child, process.pid);
            }
        }
    }
    if let Protocol::Acp(agent, _) = &launch.protocol {
        agent
            .write_settings(&workspace)
            .map_err(|e| format!("Could not write {}'s settings: {e}", agent.name()))?;
    }
    // The host's environment, not the Linux AppImage's bundled search paths. The MCP server reads
    // its settings from the environment: only the app's may reach it.
    let inherited = crate::system::env::host_env()
        .into_iter()
        .filter(|(key, _)| !(is_mcp && key.to_string_lossy().starts_with("OPENPENCIL_MCP_")));
    let mut command = app
        .shell()
        .command(executable)
        .env_clear()
        .envs(inherited)
        .args(&launch.args)
        .env("PATH", &search_path)
        .envs(launch.env.iter().map(|(key, value)| (*key, value.as_str())))
        .set_raw_out(true);
    if let Some(tokens) = &tokens {
        command = command
            .env("OPENPENCIL_MCP_AUTH_TOKEN", &tokens.server)
            .env("OPENPENCIL_MCP_APP_TOKEN", &tokens.app);
    }
    if let Some(dir) = &launch.cwd {
        command = command.current_dir(dir);
    }
    #[cfg(windows)]
    {
        command = command.env("NoDefaultCurrentDirectoryInExePath", "1");
    }
    let (mut output, child) = command.spawn().map_err(|e| e.to_string())?;

    let launched_port = match launch.protocol {
        Protocol::Mcp(port, _) => port,
        _ => 0,
    };
    let (gate, agent) = match launch.protocol {
        Protocol::Acp(agent, refuses_tools) => (
            Gate::Acp(Box::new(AcpGate::new(
                agent,
                workspace.to_string_lossy().into_owned(),
                refuses_tools,
                Arc::clone(&processes.mcp_port),
            ))),
            agent.name(),
        ),
        Protocol::Harness => (Gate::Harness, "Pi"),
        Protocol::Mcp(_, roots) => (Gate::Mcp(roots.into()), ""),
        Protocol::Plain => (Gate::Plain, ""),
    };
    let id = processes.next.fetch_add(1, Ordering::Relaxed);
    let pid = child.pid();
    let mut running = processes.lock();
    // The page that asked reloaded meanwhile, and the new one never hears of this program. The
    // MCP server is kept across reloads, and the next page takes it over.
    if !is_mcp && processes.page.load(Ordering::SeqCst) != page {
        drop(running);
        let _ = child.kill();
        return Err("The editor reloaded while the program started.".to_owned());
    }
    running.insert(
        id,
        Running {
            child: Input::new(child),
            pid,
            gate,
            agent,
            events,
            from_program: Lines::default(),
            from_editor: Lines::default(),
            stdout_text: Text::default(),
            stderr_text: Text::default(),
        },
    );
    drop(running);
    if let Some(tokens) = tokens {
        // Trusted while this run is recorded: its end or a replacement forgets the port.
        *processes.mcp_lock() = Some(McpRun {
            id,
            request: program,
            tokens,
            port: launched_port,
        });
        processes.mcp_port.store(launched_port, Ordering::SeqCst);
    }

    let app = app.clone();
    tauri::async_runtime::spawn(async move {
        while let Some(event) = output.recv().await {
            match event {
                CommandEvent::Stdout(bytes) => from_program(&app, id, &bytes),
                CommandEvent::Stderr(bytes) => {
                    if let Some(process) = app.state::<HostProcesses>().lock().get_mut(&id) {
                        let data = process.stderr_text.push(&bytes);
                        let _ = process.events.send(HostEvent::Stderr { data });
                    }
                }
                CommandEvent::Terminated(payload) => {
                    app.state::<Permissions>().ended(&app, id);
                    let processes = app.state::<HostProcesses>();
                    processes.forget_mcp(id);
                    if let Some(mut running) = app.state::<HostProcesses>().lock().remove(&id) {
                        let stdout = running.stdout_text.finish();
                        if !stdout.is_empty() {
                            let _ = running.events.send(HostEvent::Stdout { data: stdout });
                        }
                        let stderr = running.stderr_text.finish();
                        if !stderr.is_empty() {
                            let _ = running.events.send(HostEvent::Stderr { data: stderr });
                        }
                        let _ = running.events.send(HostEvent::Close {
                            code: payload.code,
                            signal: payload.signal,
                        });
                    }
                }
                CommandEvent::Error(message) => send(&app, id, HostEvent::Stderr { data: message }),
                _ => {}
            }
        }
    });
    Ok(id)
}

/// Sends a program what the editor wrote. A JSON-lines program gets whole lines once checked.
#[tauri::command]
pub async fn host_write<R: Runtime>(
    app: AppHandle<R>,
    webview: tauri::Webview<R>,
    capabilities: tauri::State<'_, DesktopCapabilities>,
    id: u32,
    data: String,
) -> Result<(), String> {
    from_editor(&webview, &capabilities)?;
    let (written, later, agent, dropped) = check_editor_input(&app, id, &data)?;
    for step in later {
        match step {
            Later::Cancel(session) => app.state::<Permissions>().cancel(&app, id, Some(&session)),
            Later::Confirm(change) => confirm_mode(&app, id, agent, change),
        }
    }
    input::written(written).await?;
    if dropped {
        return Err(format!(
            "A message longer than {} bytes was not sent.",
            lines::MAX_LINE_BYTES
        ));
    }
    Ok(())
}

/// Cuts the editor's input into lines, checks each one, and queues what passes, under the process
/// table's lock so two writes reach the program in the order the editor made them; nothing here
/// waits on the program. A login reads what the person pasted as it is.
fn check_editor_input<R: Runtime>(
    app: &AppHandle<R>,
    id: u32,
    data: &str,
) -> Result<(input::Written, Vec<Later>, &'static str, bool), String> {
    let processes = app.state::<HostProcesses>();
    let mut running = processes.lock();
    let process = running.get_mut(&id).ok_or("The program has stopped.")?;
    let mut out = Vec::new();
    let mut later = Vec::new();
    match &process.gate {
        Gate::Plain => {
            let written = process.child.bytes(data.as_bytes().to_vec());
            return Ok((written, later, process.agent, false));
        }
        // Only the app answers the server's questions on its standard input.
        Gate::Mcp(_) => return Err("The MCP server takes no input from the editor.".to_owned()),
        Gate::Acp(_) | Gate::Harness => {}
    }
    // A message past the limit reaches the program in no part; the lines before it still do.
    let read = process.from_editor.push(data.as_bytes());
    match &mut process.gate {
        Gate::Mcp(_) | Gate::Plain => unreachable!("answered above"),
        Gate::Acp(gate) => {
            for line in read.lines {
                match gate.editor_wrote(line) {
                    FromEditor::Forward(line) => out.push(line),
                    FromEditor::Refuse(answer) => {
                        if let Some(answer) = answer {
                            let _ = process.events.send(HostEvent::Stdout {
                                data: answer + "\n",
                            });
                        }
                    }
                    FromEditor::Cancel { session_id, line } => {
                        out.push(line);
                        later.push(Later::Cancel(session_id));
                    }
                    FromEditor::Confirm(change) => later.push(Later::Confirm(change)),
                }
            }
        }
        Gate::Harness => {
            for line in read.lines {
                match harness::from_editor(line) {
                    Ok(line) => out.push(line),
                    Err(Some(answer)) => {
                        let _ = process.events.send(HostEvent::Stdout {
                            data: answer + "\n",
                        });
                    }
                    Err(None) => {}
                }
            }
        }
    }
    Ok((process.child.lines(out), later, process.agent, read.dropped))
}

enum Later {
    Cancel(String),
    Confirm(acp::ModeChange),
}

/// Stops a program. Its entry stays until it exits, so the page hears it close only once it has,
/// which frees what it held, such as the MCP server's port.
#[tauri::command]
pub fn host_kill<R: Runtime>(
    app: AppHandle<R>,
    webview: tauri::Webview<R>,
    capabilities: tauri::State<'_, DesktopCapabilities>,
    id: u32,
) -> Result<(), String> {
    from_editor(&webview, &capabilities)?;
    let processes = app.state::<HostProcesses>();
    let target = processes
        .lock()
        .get(&id)
        .map(|running| (running.child.clone(), running.pid));
    let Some((child, pid)) = target else {
        return Ok(());
    };
    // A program that exited as it was stopped is stopped all the same.
    if let Err(error) = stop(&child, pid) {
        if processes.lock().contains_key(&id) {
            return Err(error);
        }
    }
    app.state::<Permissions>().ended(&app, id);
    processes.forget_mcp(id);
    Ok(())
}

fn send<R: Runtime>(app: &AppHandle<R>, id: u32, event: HostEvent) {
    if let Some(running) = app.state::<HostProcesses>().lock().get(&id) {
        let _ = running.events.send(event);
    }
}

fn from_program<R: Runtime>(app: &AppHandle<R>, id: u32, bytes: &[u8]) {
    let processes = app.state::<HostProcesses>();
    let mut running = processes.lock();
    let Some(process) = running.get_mut(&id) else {
        return;
    };
    if matches!(process.gate, Gate::Plain) {
        let data = process.stdout_text.push(bytes);
        let _ = process.events.send(HostEvent::Stdout { data });
        return;
    }
    let read = process.from_program.push(bytes);
    if read.dropped {
        let _ = process.events.send(HostEvent::Stderr {
            data: format!(
                "Dropped a message longer than {} bytes.",
                lines::MAX_LINE_BYTES
            ),
        });
    }
    let mut to_program = Vec::new();
    let mut tools = Vec::new();
    let mut files = Vec::new();
    let mut shown = String::new();
    match &mut process.gate {
        Gate::Mcp(roots) => {
            for line in read.lines {
                match mcp::consent_request(&line) {
                    Some(request) => files.push((Arc::clone(roots), request)),
                    None => shown.push_str(&(line + "\n")),
                }
            }
        }
        // Harness lines pass whole, so the editor reads one message at a time.
        Gate::Harness => {
            for line in read.lines {
                shown.push_str(&(line + "\n"));
            }
        }
        Gate::Acp(gate) => {
            for line in read.lines {
                match gate.agent_wrote(line) {
                    FromAgent::Forward(line) => shown.push_str(&(line + "\n")),
                    FromAgent::Answer(answer) | FromAgent::Send(answer) => to_program.push(answer),
                    FromAgent::Ask(ask) => tools.push(ask),
                    FromAgent::Drop => {}
                }
            }
        }
        Gate::Plain => unreachable!("passed on above"),
    }
    if !shown.is_empty() {
        let _ = process.events.send(HostEvent::Stdout { data: shown });
    }
    process.child.send(to_program);
    let agent = process.agent;
    drop(running);
    for ask in tools {
        ask_about_tool(app, id, agent, ask);
    }
    for (roots, request) in files {
        ask_about_file(app, id, roots, request);
    }
}

/// Puts a tool request to the person, and writes their answer to the agent.
fn ask_about_tool<R: Runtime>(
    app: &AppHandle<R>,
    id: u32,
    agent: &'static str,
    ask: acp::PermissionAsk,
) {
    let title = ask
        .params
        .get("toolCall")
        .and_then(|call| call.get("title"))
        .and_then(Value::as_str)
        .unwrap_or_default()
        .to_owned();
    let reject = acp::reject_option(&ask.params);
    let question = Question::Tool {
        agent: agent.to_owned(),
        params: ask.params.clone(),
    };
    let (question_id, reply) =
        app.state::<Permissions>()
            .ask(app, question, id, ask.session_id.clone());
    // A Stop that came between the agent's request and this question already cancelled the
    // questions it found, so this one is cancelled too.
    if !asked_this_turn(app, id, &ask.session_id, ask.turn) {
        app.state::<Permissions>()
            .settle(app, question_id, Reply::Cancelled);
    }
    // Kept apart from the process, so the editor hears the question ended even when the agent
    // was stopped while it waited.
    let Some(events) = app
        .state::<HostProcesses>()
        .lock()
        .get(&id)
        .map(|process| process.events.clone())
    else {
        return;
    };
    let _ = events.send(HostEvent::Permission {
        id: question_id,
        title: title.clone(),
        waiting: true,
    });
    let app = app.clone();
    tauri::async_runtime::spawn(async move {
        let reply = wait(&app, question_id, reply, QUESTION_TIMEOUT).await;
        let _ = events.send(HostEvent::Permission {
            id: question_id,
            title,
            waiting: false,
        });
        let processes = app.state::<HostProcesses>();
        let mut running = processes.lock();
        let Some(process) = running.get_mut(&id) else {
            return;
        };
        let Gate::Acp(gate) = &mut process.gate else {
            return;
        };
        // A Stop while the person answered ends the question: the agent hears it cancelled.
        let option = match &reply {
            _ if gate.turn(&ask.session_id) != ask.turn => None,
            Reply::Chose(option) => Some(option.as_str()),
            Reply::Refused => reject.as_deref(),
            Reply::Cancelled => None,
        };
        let answer = gate.answer(&ask.id, option);
        process.child.send(vec![answer]);
    });
}

/// Puts the MCP server's question about a file to the person. Allowing a document tool lets the
/// editor open and save that file; the server reads and writes other tools' files itself.
fn ask_about_file<R: Runtime>(
    app: &AppHandle<R>,
    id: u32,
    roots: Arc<[directories::Directory]>,
    request: mcp::ConsentRequest,
) {
    use directories::Consent;
    let app = app.clone();
    tauri::async_runtime::spawn(async move {
        let decide = || {
            let mime_type = request.mime_type.as_deref();
            directories::consent(&roots, mime_type, &request.tool, request.path.as_ref())
        };
        let mut allowed = match decide() {
            Consent::Allow => true,
            Consent::Deny => false,
            Consent::Ask => {
                let question = Question::File {
                    client: request.client.clone().unwrap_or_default(),
                    tool: request.tool.clone(),
                    write: request.access == mcp::Access::Write,
                    path: request.path.clone(),
                };
                let (question_id, reply) =
                    app.state::<Permissions>()
                        .ask(&app, question, id, String::new());
                matches!(
                    wait(&app, question_id, reply, FILE_QUESTION_TIMEOUT).await,
                    Reply::Chose(_)
                ) && decide() != Consent::Deny
            }
        };
        // Before the processes are locked: a folder that does not answer must not hold up the
        // other programs, or stopping them.
        if allowed && mcp::editor_opens(&request.tool) {
            // The editor opens or saves the file itself, so the answer is yes only once it can.
            if let Err(error) = give_editor(&app, &request) {
                eprintln!("[mcp] could not give the editor {}: {error}", request.path);
                allowed = false;
            }
        }
        if let Some(process) = app.state::<HostProcesses>().lock().get(&id) {
            process
                .child
                .send(vec![mcp::consent_answer(request.id, allowed)]);
        }
    });
}

/// Gives the editor a file a document tool was allowed, with the folder a save into a new one
/// needs, which the editor, given the file alone, cannot make.
fn give_editor<R: Runtime>(
    app: &AppHandle<R>,
    request: &mcp::ConsentRequest,
) -> Result<(), String> {
    use tauri_plugin_fs::FsExt;
    if request.access == mcp::Access::Write {
        if let Some(parent) = std::path::Path::new(&request.path).parent() {
            std::fs::create_dir_all(parent).map_err(|e| e.to_string())?;
        }
    }
    app.fs_scope()
        .allow_file(&request.path)
        .map_err(|e| e.to_string())
}

/// The tokens and port the editor connects to the app's MCP server with, while it runs.
#[tauri::command]
pub fn mcp_tokens<R: Runtime>(
    app: AppHandle<R>,
    webview: tauri::Webview<R>,
    capabilities: tauri::State<'_, DesktopCapabilities>,
) -> Result<Option<mcp::EditorTokens>, String> {
    from_editor(&webview, &capabilities)?;
    Ok(app
        .state::<HostProcesses>()
        .mcp_lock()
        .as_ref()
        .map(|run| run.tokens.for_editor(run.port)))
}

/// Puts a mode that never asks to the person; the editor's request goes on only if they allow it,
/// and only while the turn it was made in still runs.
fn confirm_mode<R: Runtime>(
    app: &AppHandle<R>,
    id: u32,
    agent: &'static str,
    change: acp::ModeChange,
) {
    let question = Question::Mode {
        agent: agent.to_owned(),
        mode: change.mode.clone(),
    };
    let (question_id, reply) =
        app.state::<Permissions>()
            .ask(app, question, id, change.session_id.clone());
    if !asked_this_turn(app, id, &change.session_id, change.turn) {
        app.state::<Permissions>()
            .settle(app, question_id, Reply::Cancelled);
    }
    // The editor hears that the agent waits, as it does for a tool question, so the document's
    // tab can say so; a mode has no title the person would recognise, so none is given.
    let events = app
        .state::<HostProcesses>()
        .lock()
        .get(&id)
        .map(|process| process.events.clone());
    if let Some(events) = &events {
        let _ = events.send(HostEvent::Permission {
            id: question_id,
            title: String::new(),
            waiting: true,
        });
    }
    let app = app.clone();
    tauri::async_runtime::spawn(async move {
        let reply = wait(&app, question_id, reply, QUESTION_TIMEOUT).await;
        if let Some(events) = &events {
            let _ = events.send(HostEvent::Permission {
                id: question_id,
                title: String::new(),
                waiting: false,
            });
        }
        let processes = app.state::<HostProcesses>();
        let running = processes.lock();
        let Some(process) = running.get(&id) else {
            return;
        };
        let current = match &process.gate {
            Gate::Acp(gate) => gate.turn(&change.session_id) == change.turn,
            _ => false,
        };
        if current && reply == Reply::Chose(ALLOW_MODE.to_owned()) {
            process.child.send(vec![change.line]);
        } else if let Some(request) = &change.id {
            let answer = acp::mode_refused(request);
            let _ = process.events.send(HostEvent::Stdout {
                data: answer + "\n",
            });
        }
    });
}

/// Whether the editor has not stopped `session` since a question of `turn` was put.
fn asked_this_turn<R: Runtime>(app: &AppHandle<R>, id: u32, session: &str, turn: u64) -> bool {
    let processes = app.state::<HostProcesses>();
    let running = processes.lock();
    match running.get(&id).map(|process| &process.gate) {
        Some(Gate::Acp(gate)) => gate.turn(session) == turn,
        _ => false,
    }
}

/// The person's reply, or a refusal once the question has waited too long.
async fn wait<R: Runtime>(
    app: &AppHandle<R>,
    question: u64,
    reply: tokio::sync::oneshot::Receiver<Reply>,
    timeout: Duration,
) -> Reply {
    match tokio::time::timeout(timeout, reply).await {
        Ok(Ok(reply)) => reply,
        Ok(Err(_)) => Reply::Cancelled,
        Err(_) => {
            app.state::<Permissions>()
                .settle(app, question, Reply::Refused);
            Reply::Refused
        }
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn trusts_the_mcp_port_only_while_its_run_is_recorded() {
        let processes = HostProcesses::default();
        let request: ProgramRequest = serde_json::from_value(serde_json::json!({
            "kind": "mcpServer", "port": 7700, "tokenlessClients": false,
            "root": "/", "disabledTools": [], "scope": "document"
        }))
        .unwrap();
        *processes.mcp_lock() = Some(McpRun {
            id: 2,
            request,
            tokens: mcp::McpTokens::generate().unwrap(),
            port: 7700,
        });
        processes.mcp_port.store(7700, Ordering::SeqCst);
        // An earlier server ending leaves the one that replaced it trusted.
        processes.forget_mcp(1);
        assert_eq!(processes.mcp_port.load(Ordering::SeqCst), 7700);
        processes.forget_mcp(2);
        assert_eq!(processes.mcp_port.load(Ordering::SeqCst), 0);
        assert!(processes.mcp_lock().is_none());
    }

    #[test]
    fn spells_out_the_origin_of_an_app_page() {
        let origin = |url: &str| editor_origin(&url::Url::parse(url).unwrap());
        assert_eq!(origin("tauri://localhost/index.html"), "tauri://localhost");
        assert_eq!(origin("http://tauri.localhost/"), "http://tauri.localhost");
        assert_eq!(
            origin("http://localhost:1421/editor"),
            "http://localhost:1421"
        );
    }
}
