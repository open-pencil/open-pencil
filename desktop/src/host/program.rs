//! The programs the editor may ask the app to start, and how each one starts. The editor names a
//! program and a few typed values; the executable, its arguments, its folder, and its environment
//! come from here, so a page in the editor cannot start anything else or change how these start.

use std::collections::BTreeMap;
use std::path::{Path, PathBuf};
use std::sync::{Mutex, PoisonError};

use serde::Deserialize;

use super::directories::Directory;

/// The ACP agents OpenPencil starts, as `ACP_AGENTS` in `packages/core/src/ai/providers.ts` names
/// them.
#[derive(Clone, Copy, Debug, PartialEq, Eq, Deserialize)]
#[serde(rename_all = "kebab-case")]
pub enum Agent {
    ClaudeCode,
    Codex,
    GeminiCli,
    Antigravity,
    Cursor,
    GrokBuild,
    #[serde(rename = "opencode")]
    OpenCode,
    #[serde(rename = "atomcode")]
    AtomCode,
}

impl Agent {
    pub fn name(self) -> &'static str {
        match self {
            Self::ClaudeCode => "Claude Code",
            Self::Codex => "Codex",
            Self::GeminiCli => "Gemini CLI",
            Self::Antigravity => "Antigravity",
            Self::Cursor => "Cursor",
            Self::GrokBuild => "Grok Build",
            Self::OpenCode => "OpenCode",
            Self::AtomCode => "AtomCode",
        }
    }

    fn command(self) -> (&'static str, &'static [&'static str]) {
        match self {
            Self::ClaudeCode => ("claude-agent-acp", &[]),
            Self::Codex => ("codex-acp", &[]),
            Self::GeminiCli => ("gemini", &["--acp"]),
            Self::Antigravity => ("agy", &["acp", "--process-per-session"]),
            Self::Cursor => ("cursor-agent", &["acp"]),
            Self::GrokBuild => ("grok", &["agent", "stdio"]),
            Self::OpenCode => ("opencode", &["acp"]),
            Self::AtomCode => ("atomcode", &["acp"]),
        }
    }

    /// What an agent's environment adds to the host's.
    fn env(self) -> BTreeMap<&'static str, String> {
        match self {
            Self::OpenCode => {
                BTreeMap::from([("OPENCODE_CONFIG_CONTENT", OPENCODE_RULES.to_owned())])
            }
            _ => BTreeMap::new(),
        }
    }

    /// Writes the project settings an agent reads from the folder it runs in, for the agents whose
    /// rules neither their arguments nor their environment can carry.
    pub fn write_settings(self, workspace: &Path) -> std::io::Result<()> {
        if self != Self::AtomCode {
            return Ok(());
        }
        // One start at a time, and moved into place whole: AtomCode refuses to open a session when it
        // reads the file while another start has emptied it to write it again.
        let _writing = WRITING_SETTINGS
            .lock()
            .unwrap_or_else(PoisonError::into_inner);
        let folder = workspace.join(".atomcode");
        let file = folder.join("settings.json");
        if std::fs::read_to_string(&file).is_ok_and(|now| now == ATOMCODE_SETTINGS) {
            return Ok(());
        }
        std::fs::create_dir_all(&folder)?;
        let partial = folder.join("settings.partial");
        std::fs::write(&partial, ATOMCODE_SETTINGS)?;
        std::fs::rename(partial, file)
    }

    /// The login an agent signs in with outside ACP, for the agents that have one.
    fn sign_in(self) -> Option<(&'static str, &'static [&'static str])> {
        match self {
            Self::ClaudeCode => Some((
                "claude-agent-acp",
                &["--cli", "auth", "login", "--claudeai"],
            )),
            _ => None,
        }
    }

    /// The npm package that adds ACP to an agent that lacks it.
    fn adapter_package(self) -> Option<&'static str> {
        match self {
            Self::ClaudeCode => Some("@agentclientprotocol/claude-agent-acp"),
            Self::Codex => Some("@agentclientprotocol/codex-acp"),
            _ => None,
        }
    }
}

#[derive(Clone, Copy, Debug, PartialEq, Eq, Deserialize)]
#[serde(rename_all = "lowercase")]
pub enum PackageManager {
    Npm,
    Bun,
}

/// What an install puts in place: an agent's ACP adapter, or one of OpenPencil's companions at
/// the version the editor runs.
#[derive(Clone, Debug, PartialEq, Eq, Deserialize)]
#[serde(tag = "kind", rename_all = "camelCase")]
pub enum Package {
    Adapter { agent: Agent },
    Mcp { version: String },
    Harness { version: String },
}

/// The MCP server's tool scope, as `OPENPENCIL_MCP_SCOPE` reads it.
#[derive(Clone, Copy, Debug, PartialEq, Eq, Deserialize)]
#[serde(rename_all = "lowercase")]
pub enum McpScope {
    Document,
    Selection,
}

/// A program the editor asks for, with the values it may choose.
#[derive(Clone, Debug, PartialEq, Deserialize)]
#[serde(
    tag = "kind",
    rename_all = "camelCase",
    rename_all_fields = "camelCase"
)]
pub enum ProgramRequest {
    /// An ACP agent, talking ACP over its standard streams. One that `refuses_tools` has every
    /// permission request refused without asking, for a connection in which nothing may run;
    /// the editor can ask for less this way, never more.
    Agent {
        agent: Agent,
        #[serde(default)]
        refuses_tools: bool,
    },
    /// An agent's own login, which prints a page to open and reads a pasted code.
    SignIn { agent: Agent },
    Install {
        manager: PackageManager,
        package: Package,
    },
    /// OpenPencil's MCP server, with tokens the app makes (`super::mcp`).
    McpServer {
        /// Where it listens, from Settings › MCP; `OPENPENCIL_MCP_PORT` overrides it.
        port: u16,
        /// MCP clients may connect without a token, with the client token's reach.
        tokenless_clients: bool,
        /// The folder its file tools work in.
        root: PathBuf,
        #[serde(default)]
        directories: Vec<Directory>,
        disabled_tools: Vec<String>,
        scope: McpScope,
    },
    /// The Pi harness companion, signed in with an API key or Pi's own folder.
    Harness {
        api_key: Option<String>,
        agent_dir: Option<PathBuf>,
    },
}

/// How a program's streams are read: whether the app checks what passes between it and the
/// editor.
#[derive(Clone, Debug, PartialEq, Eq)]
pub enum Protocol {
    /// ACP, whose permission requests and session settings the app handles; the flag refuses
    /// every request the person would be asked.
    Acp(Agent, bool),
    /// The harness's JSON lines, whose session settings the app checks.
    Harness,
    /// The MCP server, which asks the app before a tool reads or writes a file it was given, on
    /// the port it listens on.
    Mcp(u16, Vec<Directory>),
    /// Output passed to the editor as it is.
    Plain,
}

/// A program resolved to what starts it.
#[derive(Debug, PartialEq, Eq)]
pub struct Launch {
    pub program: &'static str,
    pub args: Vec<String>,
    pub env: BTreeMap<&'static str, String>,
    /// Where it runs; `None` keeps the app's own folder.
    pub cwd: Option<PathBuf>,
    pub protocol: Protocol,
}

/// What a launch needs from the app that started it.
pub struct LaunchContext<'a> {
    /// The folder agents run in (`agent_workspace`).
    pub workspace: &'a Path,
    /// The editor's origin, which the MCP server lets call it.
    pub origin: &'a str,
    /// The MCP port the app was started with, `OPENPENCIL_MCP_PORT`, over the editor's.
    pub mcp_port: Option<u16>,
}

/// A port the MCP server may listen on: unprivileged, so any user can open it.
pub fn mcp_port(text: &str) -> Result<u16, String> {
    text.trim()
        .parse::<u16>()
        .ok()
        .filter(|port| *port >= 1024)
        .ok_or_else(|| format!("{text:?} is not a port between 1024 and 65535."))
}

/// How long a started MCP server waits for the app before it exits; see `spawn.ts`.
const MCP_APP_TIMEOUT_MS: u32 = 30_000;

/// OpenCode runs shell commands and edits files without asking unless its rules say otherwise, so
/// it starts with rules that ask for all but OpenPencil's tools, the scripts that call them
/// (`execute`; what a script does is asked for itself), and its own questions and to-do list. The
/// last matching rule wins, so the order counts. They come after the person's general rules and
/// before those they set for one of OpenCode's agents.
const OPENCODE_RULES: &str = r#"{"permission":{"*":"ask","execute":"allow","question":"allow","todowrite":"allow","open-pencil_*":"allow"}}"#;

/// AtomCode runs most shell commands and edits files without asking, and has no setting that asks
/// for each, so these project settings take away the tools that do. A `deny` holds in every mode
/// and over the person's own rules, and reaches the agents AtomCode starts itself. Each tool is
/// named, since AtomCode 5.3.1 does not count `bash_start` as `bash`.
const ATOMCODE_SETTINGS: &str = r#"{"permissions":{"deny":["bash","bash_start","pwsh","pwsh_start","write_file","edit_file","parallel_edit_files","search_replace","open_file"]}}"#;

/// Held while a start writes [`ATOMCODE_SETTINGS`].
static WRITING_SETTINGS: Mutex<()> = Mutex::new(());

const PUBLIC_REGISTRY: &str = "--registry=https://registry.npmjs.org";

fn install(manager: &PackageManager, package: &Package) -> Result<Launch, String> {
    let name = package_name(package)?;
    let args = match manager {
        PackageManager::Npm => vec!["install", "--global", &name, PUBLIC_REGISTRY],
        PackageManager::Bun => {
            if matches!(package, Package::Adapter { .. }) {
                return Err("Agent adapters install with npm.".to_owned());
            }
            vec!["add", "--global", &name, PUBLIC_REGISTRY]
        }
    };
    let program = match manager {
        PackageManager::Npm => "npm",
        PackageManager::Bun => "bun",
    };
    Ok(plain(
        program,
        args.into_iter().map(str::to_owned).collect(),
    ))
}

/// The MCP server's folders as PATH spells a list; a folder whose name holds the separator is
/// refused. Windows quotes such a folder rather than refusing it, and the server does not undo the
/// quotes, so it is refused there too.
fn root_list(roots: &[Directory]) -> Result<String, String> {
    let separator = if cfg!(windows) { ';' } else { ':' };
    if roots
        .iter()
        .any(|dir| dir.path.to_string_lossy().contains(separator))
    {
        return Err("An MCP folder's name contains the path list separator.".to_owned());
    }
    std::env::join_paths(roots.iter().map(|dir| &dir.path))
        .map_err(|_| "An MCP folder's name contains the path list separator.")?
        .into_string()
        .map_err(|_| "An MCP folder's path is not Unicode.".to_owned())
}

fn harness_env(
    api_key: Option<&String>,
    agent_dir: Option<&PathBuf>,
) -> Result<BTreeMap<&'static str, String>, String> {
    Ok(match (api_key, agent_dir) {
        (Some(key), None) => BTreeMap::from([("OPENPENCIL_HARNESS_API_KEY", key.clone())]),
        (None, Some(dir)) if dir.is_absolute() => BTreeMap::from([(
            "OPENPENCIL_HARNESS_AGENT_DIR",
            dir.to_string_lossy().into_owned(),
        )]),
        (None, None) => BTreeMap::new(),
        _ => {
            return Err("The harness signs in with an API key or an absolute Pi folder.".to_owned())
        }
    })
}

impl ProgramRequest {
    pub fn launch(&self, context: &LaunchContext) -> Result<Launch, String> {
        match self {
            Self::Agent {
                agent,
                refuses_tools,
            } => {
                let (program, args) = agent.command();
                Ok(Launch {
                    program,
                    args: strings(args),
                    env: agent.env(),
                    // Antigravity adds its process folder to the session's workspace.
                    cwd: Some(context.workspace.to_path_buf()),
                    protocol: Protocol::Acp(*agent, *refuses_tools),
                })
            }
            Self::SignIn { agent } => {
                let (program, args) = agent
                    .sign_in()
                    .ok_or_else(|| format!("{} signs in through ACP.", agent.name()))?;
                Ok(plain(program, strings(args)))
            }
            Self::Install { manager, package } => install(manager, package),
            Self::McpServer {
                port,
                tokenless_clients,
                root,
                directories,
                disabled_tools,
                scope,
            } => {
                let port = match context.mcp_port {
                    Some(port) => port,
                    None => mcp_port(&port.to_string())?,
                };
                let roots = if directories.is_empty() {
                    vec![Directory {
                        path: root.clone(),
                        trusted: false,
                    }
                    .canonical()?]
                } else {
                    directories
                        .iter()
                        .map(Directory::canonical)
                        .collect::<Result<Vec<_>, _>>()?
                };
                if let Some(tool) = disabled_tools.iter().find(|tool| !is_tool_name(tool)) {
                    return Err(format!("{tool:?} is not a tool name."));
                }
                let mut env = BTreeMap::from([
                    ("PORT", port.to_string()),
                    // The server asks over its standard streams before a tool reads or writes
                    // a file it was given; only the app holds those streams.
                    ("OPENPENCIL_MCP_CONSENT", "stdio".to_owned()),
                    ("OPENPENCIL_MCP_CORS_ORIGIN", context.origin.to_owned()),
                    ("OPENPENCIL_MCP_TCP", "1".to_owned()),
                    ("OPENPENCIL_MCP_ROOT", root_list(&roots)?),
                    (
                        "OPENPENCIL_MCP_APP_TIMEOUT_MS",
                        MCP_APP_TIMEOUT_MS.to_string(),
                    ),
                    // Killing a Windows shim leaves the server it started; it exits when its
                    // standard input closes with the app's end of the pipe.
                    ("OPENPENCIL_MCP_EXIT_ON_STDIN_CLOSE", "1".to_owned()),
                    ("OPENPENCIL_MCP_DISABLED_TOOLS", disabled_tools.join(",")),
                ]);
                // Set either way, so a value the app was started with never reaches the server.
                env.insert(
                    "OPENPENCIL_MCP_TOKENLESS_CLIENTS",
                    if *tokenless_clients { "1" } else { "0" }.to_owned(),
                );
                env.insert(
                    "OPENPENCIL_MCP_SCOPE",
                    match scope {
                        McpScope::Document => "document",
                        McpScope::Selection => "selection",
                    }
                    .to_owned(),
                );
                Ok(Launch {
                    env,
                    protocol: Protocol::Mcp(port, roots),
                    ..plain("openpencil-mcp-http", Vec::new())
                })
            }
            Self::Harness { api_key, agent_dir } => {
                let env = harness_env(api_key.as_ref(), agent_dir.as_ref())?;
                Ok(Launch {
                    env,
                    protocol: Protocol::Harness,
                    ..plain("openpencil-harness", Vec::new())
                })
            }
        }
    }
}

fn plain(program: &'static str, args: Vec<String>) -> Launch {
    Launch {
        program,
        args,
        env: BTreeMap::new(),
        cwd: None,
        protocol: Protocol::Plain,
    }
}

fn strings(args: &[&str]) -> Vec<String> {
    args.iter().map(|arg| (*arg).to_owned()).collect()
}

fn package_name(package: &Package) -> Result<String, String> {
    match package {
        Package::Adapter { agent } => agent
            .adapter_package()
            .map(str::to_owned)
            .ok_or_else(|| format!("{} needs no adapter.", agent.name())),
        Package::Mcp { version } => companion("@open-pencil/mcp", version),
        Package::Harness { version } => companion("@open-pencil/harness", version),
    }
}

/// A companion pinned to a release version, `1.2.3` or `1.2.3-beta.4`, so the install cannot
/// name a tag, a range, a path, or another registry.
fn companion(name: &str, version: &str) -> Result<String, String> {
    let parsed =
        semver::Version::parse(version).map_err(|_| format!("{version:?} is not a version."))?;
    let release = parsed.build.is_empty()
        && (parsed.pre.is_empty()
            || parsed
                .pre
                .as_str()
                .strip_prefix("beta.")
                .is_some_and(|n| n.parse::<u32>().is_ok_and(|n| n > 0) && !n.starts_with('0')));
    if !release {
        return Err(format!("{version:?} is not a release version."));
    }
    Ok(format!("{name}@{version}"))
}

pub fn is_tool_name(name: &str) -> bool {
    !name.is_empty()
        && name
            .bytes()
            .all(|b| b.is_ascii_alphanumeric() || b == b'_' || b == b'-')
}

#[cfg(test)]
mod tests {
    use super::*;

    fn context(workspace: &Path) -> LaunchContext<'_> {
        LaunchContext {
            workspace,
            origin: "tauri://localhost",
            mcp_port: None,
        }
    }

    fn request(json: serde_json::Value) -> ProgramRequest {
        serde_json::from_value(json).expect("a program request")
    }

    #[test]
    fn starts_agents_in_the_workspace_with_their_fixed_arguments() {
        let workspace = Path::new("/data/agent-workspace");
        let launch = request(serde_json::json!({ "kind": "agent", "agent": "antigravity" }))
            .launch(&context(workspace))
            .unwrap();
        assert_eq!(launch.program, "agy");
        assert_eq!(launch.args, ["acp", "--process-per-session"]);
        assert_eq!(launch.cwd.as_deref(), Some(workspace));
        assert!(launch.env.is_empty());
        assert_eq!(launch.protocol, Protocol::Acp(Agent::Antigravity, false));
        let launch = request(serde_json::json!({ "kind": "agent", "agent": "opencode" }))
            .launch(&context(workspace))
            .unwrap();
        assert_eq!(launch.program, "opencode");
        assert_eq!(launch.args, ["acp"]);
        assert_eq!(launch.cwd.as_deref(), Some(workspace));
        assert_eq!(launch.protocol, Protocol::Acp(Agent::OpenCode, false));
    }

    #[test]
    fn starts_opencode_with_rules_that_ask() {
        let launch = request(serde_json::json!({ "kind": "agent", "agent": "opencode" }))
            .launch(&context(Path::new("/w")))
            .unwrap();
        let config: serde_json::Value =
            serde_json::from_str(&launch.env["OPENCODE_CONFIG_CONTENT"]).unwrap();
        let rules = &config["permission"];
        assert_eq!(rules["*"], "ask");
        assert_eq!(rules["open-pencil_*"], "allow");
        // The last matching rule wins, so the one for everything comes first.
        assert!(launch.env["OPENCODE_CONFIG_CONTENT"].starts_with(r#"{"permission":{"*":"ask","#));
    }

    #[test]
    fn starts_atomcode_without_its_shell_and_file_editing_tools() {
        let workspace = tempfile::tempdir().unwrap();
        let file = workspace.path().join(".atomcode/settings.json");
        Agent::OpenCode.write_settings(workspace.path()).unwrap();
        assert!(!file.exists());
        Agent::AtomCode.write_settings(workspace.path()).unwrap();
        // Whatever changed the rules since, the next start puts them back.
        std::fs::write(&file, "{}").unwrap();
        Agent::AtomCode.write_settings(workspace.path()).unwrap();
        let settings: serde_json::Value =
            serde_json::from_str(&std::fs::read_to_string(&file).unwrap()).unwrap();
        let denied = settings["permissions"]["deny"].as_array().unwrap();
        for tool in ["bash", "bash_start", "write_file", "edit_file"] {
            assert!(denied.iter().any(|name| name == tool), "{tool}");
        }
    }

    #[test]
    fn starts_atomcode_only_once_its_whole_settings_are_written() {
        let workspace = tempfile::tempdir().unwrap();
        let file = workspace.path().join(".atomcode/settings.json");
        for _ in 0..200 {
            let _ = std::fs::remove_file(&file);
            std::thread::scope(|scope| {
                for _ in 0..4 {
                    scope.spawn(|| {
                        Agent::AtomCode.write_settings(workspace.path()).unwrap();
                        assert_eq!(std::fs::read_to_string(&file).unwrap(), ATOMCODE_SETTINGS);
                    });
                }
            });
        }
    }

    #[test]
    fn takes_no_command_arguments_or_environment_from_the_editor() {
        for extra in [
            serde_json::json!({ "kind": "agent", "agent": "codex", "args": ["-c", "x"] }),
            serde_json::json!({ "kind": "agent", "agent": "codex", "env": { "NODE_OPTIONS": "-r x" } }),
        ] {
            let launch = request(extra).launch(&context(Path::new("/w"))).unwrap();
            assert!(launch.args.is_empty());
            assert!(launch.env.is_empty());
        }
        assert!(serde_json::from_value::<ProgramRequest>(
            serde_json::json!({ "kind": "agent", "agent": "sh" })
        )
        .is_err());
    }

    #[test]
    fn signs_in_only_agents_with_a_login() {
        let launch = request(serde_json::json!({ "kind": "signIn", "agent": "claude-code" }))
            .launch(&context(Path::new("/w")))
            .unwrap();
        assert_eq!(launch.args, ["--cli", "auth", "login", "--claudeai"]);
        assert!(
            request(serde_json::json!({ "kind": "signIn", "agent": "codex" }))
                .launch(&context(Path::new("/w")))
                .is_err()
        );
    }

    #[test]
    fn installs_only_adapters_and_released_companions() {
        let install = |package: serde_json::Value, manager: &str| {
            request(
                serde_json::json!({ "kind": "install", "manager": manager, "package": package }),
            )
            .launch(&context(Path::new("/w")))
        };
        assert_eq!(
            install(
                serde_json::json!({ "kind": "adapter", "agent": "codex" }),
                "npm"
            )
            .unwrap()
            .args,
            [
                "install",
                "--global",
                "@agentclientprotocol/codex-acp",
                PUBLIC_REGISTRY
            ]
        );
        assert_eq!(
            install(
                serde_json::json!({ "kind": "mcp", "version": "0.16.0-beta.2" }),
                "bun"
            )
            .unwrap()
            .args,
            [
                "add",
                "--global",
                "@open-pencil/mcp@0.16.0-beta.2",
                PUBLIC_REGISTRY
            ]
        );
        for version in [
            "latest",
            "^1.0.0",
            "1.0.0-beta.0",
            "1.0.0-rc.1",
            "file:../x",
            "1.0.0+x",
        ] {
            assert!(
                install(
                    serde_json::json!({ "kind": "harness", "version": version }),
                    "npm"
                )
                .is_err(),
                "{version}"
            );
        }
        assert!(install(
            serde_json::json!({ "kind": "adapter", "agent": "gemini-cli" }),
            "npm"
        )
        .is_err());
    }

    #[test]
    fn checks_what_the_mcp_server_is_given() {
        let root = std::env::temp_dir();
        let mcp = |port: u16, tokenless: bool, tools: &[&str]| {
            request(serde_json::json!({
                "kind": "mcpServer",
                "port": port,
                "tokenlessClients": tokenless,
                "root": root,
                "disabledTools": tools,
                "scope": "selection"
            }))
        };
        let server = |tokenless: bool, tools: &[&str]| {
            mcp(7610, tokenless, tools).launch(&context(Path::new("/w")))
        };
        let launch = server(false, &["eval", "export_image"]).unwrap();
        assert_eq!(launch.env["PORT"], "7610");
        assert!(matches!(launch.protocol, Protocol::Mcp(7610, _)));
        // The port the app was started with wins over the editor's.
        let overridden = mcp(7610, false, &[])
            .launch(&LaunchContext {
                mcp_port: Some(7700),
                ..context(Path::new("/w"))
            })
            .unwrap();
        assert_eq!(overridden.env["PORT"], "7700");
        // A privileged port, or none, is refused.
        assert!(mcp(80, false, &[])
            .launch(&context(Path::new("/w")))
            .is_err());
        assert!(mcp(0, false, &[])
            .launch(&context(Path::new("/w")))
            .is_err());
        assert_eq!(
            launch.env["OPENPENCIL_MCP_CORS_ORIGIN"],
            "tauri://localhost"
        );
        assert_eq!(
            launch.env["OPENPENCIL_MCP_DISABLED_TOOLS"],
            "eval,export_image"
        );
        assert_eq!(launch.env["OPENPENCIL_MCP_SCOPE"], "selection");
        assert_eq!(launch.env["OPENPENCIL_MCP_CONSENT"], "stdio");
        assert_eq!(launch.env["OPENPENCIL_MCP_TOKENLESS_CLIENTS"], "0");
        assert_eq!(
            server(true, &[]).unwrap().env["OPENPENCIL_MCP_TOKENLESS_CLIENTS"],
            "1"
        );
        assert!(server(false, &["a,b"]).is_err());
    }

    #[test]
    fn gives_the_server_its_folders_as_a_path_list() {
        let temp = tempfile::tempdir().unwrap();
        let base = temp.path();
        let first = base.join("designs, shared");
        let second = base.join("notes");
        std::fs::create_dir(&first).unwrap();
        std::fs::create_dir(&second).unwrap();
        let mut spec = serde_json::json!({"kind": "mcpServer", "port": 7610,
            "tokenlessClients": false, "root": base, "disabledTools": [], "scope": "document"});
        let fallback = request(spec.clone()).launch(&context(base)).unwrap();
        assert_eq!(
            Path::new(&fallback.env["OPENPENCIL_MCP_ROOT"]),
            base.canonicalize().unwrap()
        );
        assert!(
            matches!(fallback.protocol, Protocol::Mcp(_, roots) if roots.len() == 1 && !roots[0].trusted)
        );
        spec["directories"] = serde_json::json!([{ "path": first, "trusted": true }, { "path": second, "trusted": false }]);
        let launch = request(spec.clone()).launch(&context(base)).unwrap();
        let paths: Vec<PathBuf> =
            std::env::split_paths(&launch.env["OPENPENCIL_MCP_ROOT"]).collect();
        assert_eq!(
            paths,
            [
                first.canonicalize().unwrap(),
                second.canonicalize().unwrap()
            ]
        );
        spec["directories"][1]["path"] = serde_json::json!("relative");
        assert!(request(spec.clone()).launch(&context(base)).is_err());
        // A folder whose name holds the separator cannot be listed, so it is refused.
        #[cfg(unix)]
        {
            let colon = base.join("a:b");
            std::fs::create_dir(&colon).unwrap();
            spec["directories"][1]["path"] = serde_json::json!(colon);
            assert!(request(spec).launch(&context(base)).is_err());
        }
    }

    #[test]
    fn reads_an_unprivileged_mcp_port() {
        assert_eq!(mcp_port(" 7700 "), Ok(7700));
        for refused in ["", "80", "0", "65536", "7600x", "-1"] {
            assert!(mcp_port(refused).is_err(), "{refused}");
        }
    }

    #[test]
    fn signs_the_harness_in_one_way() {
        let harness = |value: serde_json::Value| {
            let mut json = serde_json::json!({ "kind": "harness" });
            json.as_object_mut()
                .unwrap()
                .extend(value.as_object().unwrap().clone());
            request(json).launch(&context(Path::new("/w")))
        };
        assert_eq!(
            harness(serde_json::json!({ "apiKey": "k" })).unwrap().env
                ["OPENPENCIL_HARNESS_API_KEY"],
            "k"
        );
        assert!(harness(serde_json::json!({ "agentDir": "relative" })).is_err());
        assert!(harness(serde_json::json!({ "apiKey": "k", "agentDir": "/p" })).is_err());
    }
}
