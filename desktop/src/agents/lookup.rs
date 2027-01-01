use std::collections::BTreeMap;
use std::io::ErrorKind;
use std::path::{Path, PathBuf};
use std::process::{Command, Stdio};
use std::time::{Duration, Instant};

// Only inspect known executables. Discovery never launches an agent or reads credentials;
// it runs only OpenPencil's own companions, and only to ask their version.
const EXECUTABLES: &[&str] = &[
    "claude",
    "claude-agent-acp",
    "codex",
    "codex-acp",
    "gemini",
    "agy",
    "cursor-agent",
    "grok",
    "opencode",
    "openpencil-mcp-http",
    "openpencil-harness",
    "npm",
    "bun",
];

// OpenPencil's own companions, whose installed version must match the app.
const PACKAGES: &[(&str, &str)] = &[
    ("openpencil-mcp-http", "@open-pencil/mcp"),
    ("openpencil-harness", "@open-pencil/harness"),
];

#[derive(serde::Serialize)]
#[serde(rename_all = "camelCase")]
pub struct AgentLookup {
    executables: BTreeMap<String, Option<String>>,
    /// Versions OpenPencil's companions report for `--version`; `None` when one predates it.
    versions: BTreeMap<String, Option<String>>,
    /// Whether this user can write npm's global package folder; `None` without npm or when npm
    /// does not say where it is. A distribution's Node usually needs administrator rights there.
    npm_global_writable: Option<bool>,
    search_path: String,
}

/// Long enough for a cold Node start, short enough that a companion which ignores the flags
/// and keeps running cannot hold up setup.
const VERSION_TIMEOUT: Duration = Duration::from_secs(5);
/// How often a started program is asked whether it has finished.
const POLL_INTERVAL: Duration = Duration::from_millis(25);

/// The version line a companion prints for `--version`, or `None` for anything else.
fn parse_version(output: &str) -> Option<String> {
    let line = output.lines().next()?.trim();
    semver::Version::parse(line).ok().map(|_| line.to_owned())
}

/// Asks one of OpenPencil's own companions for its version. Asking the program reports what
/// actually runs, through npm and bun shims, `.cmd` wrappers on Windows, and version managers.
/// `--help` follows so that a release older than `--version` prints its help and exits; it has
/// no version line, which reads as outdated.
fn companion_version(executable: &Path, search_path: &str, timeout: Duration) -> Option<String> {
    parse_version(&run_for_output(
        executable,
        &["--version", "--help"],
        search_path,
        timeout,
    )?)
}

/// Runs a discovered program without a window and returns what it printed, or `None` when it
/// fails to start or outlives `timeout`.
fn run_for_output(
    executable: &Path,
    args: &[&str],
    search_path: &str,
    timeout: Duration,
) -> Option<String> {
    // Into a file rather than a pipe: a program that prints more than a pipe holds waits for a
    // reader, and a process it leaves running would hold the pipe open and keep that reader waiting.
    let printed = tempfile::NamedTempFile::new().ok()?;
    let mut command = Command::new(executable);
    crate::system::env::use_host_env(&mut command)
        .args(args)
        .env("PATH", search_path)
        .stdin(Stdio::null())
        .stdout(printed.reopen().ok()?)
        .stderr(Stdio::null());
    #[cfg(windows)]
    {
        use std::os::windows::process::CommandExt;
        const CREATE_NO_WINDOW: u32 = 0x0800_0000;
        command.creation_flags(CREATE_NO_WINDOW);
    }
    let deadline = Instant::now() + timeout;
    let mut child = loop {
        match command.spawn() {
            Ok(child) => break child,
            // Still open for writing somewhere, as it is while it is being installed.
            Err(error)
                if error.kind() == ErrorKind::ExecutableFileBusy && Instant::now() < deadline =>
            {
                std::thread::sleep(POLL_INTERVAL);
            }
            Err(_) => return None,
        }
    };
    while child.try_wait().ok()?.is_none() {
        if Instant::now() >= deadline {
            let _ = child.kill();
            let _ = child.wait();
            return None;
        }
        std::thread::sleep(POLL_INTERVAL);
    }
    std::fs::read_to_string(printed.path()).ok()
}

/// The folder `npm install --global` writes packages into, below the prefix npm reports.
fn npm_global_packages(prefix: &Path) -> PathBuf {
    if cfg!(windows) {
        prefix.join("node_modules")
    } else {
        prefix.join("lib").join("node_modules")
    }
}

/// The closest folder that exists at or above `path`. npm creates the missing ones, so writing
/// there is what decides whether an install can succeed.
fn nearest_existing(path: &Path) -> Option<&Path> {
    path.ancestors().find(|dir| dir.is_dir())
}

/// Whether this process can create files in `dir`, checked by creating and removing one, since
/// permission bits alone do not account for ownership, ACLs, or read-only mounts.
fn can_write(dir: &Path) -> bool {
    let probe = dir.join(format!(".openpencil-write-check-{}", std::process::id()));
    match std::fs::OpenOptions::new()
        .write(true)
        .create_new(true)
        .open(&probe)
    {
        Ok(_) => {
            let _ = std::fs::remove_file(&probe);
            true
        }
        Err(_) => false,
    }
}

fn npm_global_writable(npm: &Path, search_path: &str, timeout: Duration) -> Option<bool> {
    let output = run_for_output(npm, &["prefix", "--global"], search_path, timeout)?;
    let prefix = output.lines().next()?.trim();
    if prefix.is_empty() {
        return None;
    }
    Some(can_write(nearest_existing(&npm_global_packages(
        Path::new(prefix),
    ))?))
}

fn lookup_with(
    search_path: String,
    resolve: impl Fn(&str) -> Option<PathBuf>,
    version: impl Fn(&Path) -> Option<String>,
    npm_writable: impl Fn(&Path) -> Option<bool>,
) -> AgentLookup {
    let resolved: BTreeMap<&str, Option<PathBuf>> = EXECUTABLES
        .iter()
        .map(|command| (*command, resolve(command)))
        .collect();
    let npm_global_writable = resolved
        .get("npm")
        .cloned()
        .flatten()
        .and_then(|npm| npm_writable(&npm));
    AgentLookup {
        npm_global_writable,
        executables: resolved
            .iter()
            .map(|(command, path)| {
                (
                    (*command).to_owned(),
                    path.as_ref()
                        .map(|path| path.to_string_lossy().into_owned()),
                )
            })
            .collect(),
        versions: PACKAGES
            .iter()
            .map(|(command, package)| {
                let path = resolved.get(command).cloned().flatten();
                ((*package).to_owned(), path.and_then(|path| version(&path)))
            })
            .collect(),
        search_path,
    }
}

/// Why the agents could not be found, as the chat shows it.
#[derive(Debug, thiserror::Error, serde_with::SerializeDisplay)]
pub enum LookupError {
    #[error("Could not discover local agents.")]
    Discovering,
}

#[tauri::command]
pub async fn agent_lookup() -> Result<AgentLookup, LookupError> {
    tauri::async_runtime::spawn_blocking(|| {
        // Outside the AppImage's own folders, so a found program runs as from a terminal.
        let current = crate::system::env::host_path();
        let search_path = super::path::augment_path(&current, &super::path::candidate_dirs());
        let cwd = std::env::current_dir().unwrap_or_else(|_| Path::new("/").to_path_buf());
        lookup_with(
            search_path.clone(),
            |command| which::which_in(command, Some(&search_path), &cwd).ok(),
            |executable| companion_version(executable, &search_path, VERSION_TIMEOUT),
            |npm| npm_global_writable(npm, &search_path, VERSION_TIMEOUT),
        )
    })
    .await
    .map_err(|_| LookupError::Discovering)
}

/// The folder coding agents start in (`crate::host::agent_workspace_dir`).
#[tauri::command]
pub fn agent_workspace(app: tauri::AppHandle) -> Result<String, String> {
    Ok(crate::host::agent_workspace_dir(&app)?
        .to_string_lossy()
        .into_owned())
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn reports_the_adapter_missing_when_only_the_agent_cli_is_installed() {
        let agent_dir = Path::new("/agents/bin");
        let result = lookup_with(
            agent_dir.to_string_lossy().into_owned(),
            |command| match command {
                "claude" | "npm" | "openpencil-mcp-http" => Some(agent_dir.join(command)),
                _ => None,
            },
            |_| Some("0.15.1".to_owned()),
            |_| Some(false),
        );
        assert_eq!(result.npm_global_writable, Some(false));
        assert_eq!(
            result.executables["claude"],
            Some(agent_dir.join("claude").to_string_lossy().into_owned())
        );
        assert_eq!(result.executables["claude-agent-acp"], None);
        assert_eq!(
            result.versions["@open-pencil/mcp"],
            Some("0.15.1".to_owned())
        );
        assert_eq!(result.versions["@open-pencil/harness"], None);
    }

    #[test]
    fn checks_npm_only_when_npm_is_found() {
        let result = lookup_with("/bin".to_owned(), |_| None, |_| None, |_| Some(true));
        assert_eq!(result.npm_global_writable, None);
    }

    #[test]
    fn probes_write_access_to_the_global_package_folder() {
        let home = tempfile::tempdir().expect("create prefix");
        let prefix = home.path().to_path_buf();
        let packages = if cfg!(windows) {
            prefix.join("node_modules")
        } else {
            prefix.join("lib").join("node_modules")
        };
        // A fresh user prefix has no package folder yet; npm creates it, so the prefix decides.
        assert_eq!(npm_global_packages(&prefix), packages);
        assert_eq!(nearest_existing(&packages), Some(prefix.as_path()));
        std::fs::create_dir_all(&packages).expect("create package folder");
        assert_eq!(nearest_existing(&packages), Some(packages.as_path()));
        assert!(can_write(&packages));
        // The probe leaves nothing behind.
        assert_eq!(
            std::fs::read_dir(&packages).expect("read folder").count(),
            0
        );
        assert!(!can_write(&prefix.join("missing")));
    }

    #[test]
    fn reads_only_a_version_line() {
        assert_eq!(parse_version("0.15.1\n"), Some("0.15.1".to_owned()));
        assert_eq!(
            parse_version("1.0.0-beta.2\n"),
            Some("1.0.0-beta.2".to_owned())
        );
        // A release older than `--version` prints its help instead.
        assert_eq!(
            parse_version("openpencil-mcp-http\n\nStart the server."),
            None
        );
        assert_eq!(parse_version("1.2\n"), None);
        assert_eq!(parse_version(""), None);
    }

    #[cfg(unix)]
    /// An executable script in a temporary directory, removed when the directory drops.
    fn script(name: &str, body: &str) -> (tempfile::TempDir, PathBuf) {
        use std::os::unix::fs::PermissionsExt;
        let dir = tempfile::tempdir().unwrap();
        let path = dir.path().join(name);
        std::fs::write(&path, format!("#!/bin/sh\n{body}\n")).unwrap();
        std::fs::set_permissions(&path, std::fs::Permissions::from_mode(0o755)).unwrap();
        (dir, path)
    }

    #[cfg(unix)]
    #[test]
    fn asks_a_companion_for_its_version() {
        let (_dir, current) = script("current", "echo 0.15.1");
        let path = std::env::var("PATH").unwrap_or_default();
        assert_eq!(
            companion_version(&current, &path, VERSION_TIMEOUT),
            Some("0.15.1".to_owned())
        );
    }

    #[cfg(unix)]
    #[test]
    fn stops_a_companion_that_ignores_the_flags() {
        let (_dir, stuck) = script("stuck", "sleep 30");
        let path = std::env::var("PATH").unwrap_or_default();
        let started = Instant::now();
        assert_eq!(
            companion_version(&stuck, &path, Duration::from_millis(200)),
            None
        );
        assert!(started.elapsed() < Duration::from_secs(5));
    }

    #[cfg(unix)]
    #[test]
    fn waits_for_a_companion_that_is_still_being_written() {
        let (_dir, current) = script("current", "echo 0.15.1");
        let path = std::env::var("PATH").unwrap_or_default();
        let writing = std::fs::OpenOptions::new()
            .append(true)
            .open(&current)
            .unwrap();
        let written = std::thread::spawn(move || {
            std::thread::sleep(POLL_INTERVAL * 4);
            drop(writing);
        });
        assert_eq!(
            companion_version(&current, &path, VERSION_TIMEOUT),
            Some("0.15.1".to_owned())
        );
        written.join().unwrap();
    }

    #[cfg(unix)]
    #[test]
    fn reads_more_than_a_pipe_holds() {
        let (_dir, wordy) = script("wordy", "head -c 200000 /dev/zero | tr '\\0' x");
        let path = std::env::var("PATH").unwrap_or_default();
        let output = run_for_output(&wordy, &[], &path, VERSION_TIMEOUT);
        assert_eq!(output.map(|output| output.len()), Some(200_000));
    }

    #[cfg(unix)]
    #[test]
    fn does_not_wait_for_what_a_companion_leaves_running() {
        let (_dir, leaving) = script("leaving", "sleep 3 &\necho 0.15.1");
        let path = std::env::var("PATH").unwrap_or_default();
        let started = Instant::now();
        assert_eq!(
            companion_version(&leaving, &path, VERSION_TIMEOUT),
            Some("0.15.1".to_owned())
        );
        assert!(started.elapsed() < Duration::from_secs(3));
    }
}
