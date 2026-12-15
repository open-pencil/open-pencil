//! What the system and environment tell the frontend about where it runs, and the environment
//! the programs it starts get.

use std::collections::HashMap;
use std::ffi::OsString;
use std::path::{Path, PathBuf};
use std::process::Command;

/// Version of the system WebView engine the app is rendering in, so the
/// startup support gate can name it when the engine is too old. Uses the
/// WebKit bundle version on macOS, the WebKitGTK version on Linux, and the
/// WebView2 runtime version on Windows; `None` when the runtime cannot report it.
#[tauri::command]
pub fn webview_version() -> Option<String> {
    tauri::webview_version().ok()
}

/// Whether the environment turns off pings and usage stats: `OPENPENCIL_TELEMETRY` set to
/// `0`, `false`, or `no`, or `DO_NOT_TRACK` set to anything but `0` or `false`.
#[tauri::command]
pub fn sharing_disabled_by_env() -> bool {
    let is_off = |name: &str, off: &[&str]| {
        std::env::var(name)
            .map(|value| off.contains(&value.trim().to_ascii_lowercase().as_str()))
            .unwrap_or(false)
    };
    let do_not_track = std::env::var("DO_NOT_TRACK")
        .map(|value| {
            !matches!(
                value.trim().to_ascii_lowercase().as_str(),
                "" | "0" | "false"
            )
        })
        .unwrap_or(false);
    is_off("OPENPENCIL_TELEMETRY", &["0", "false", "no"]) || do_not_track
}

/// The AppImage's mount directory, while the app runs from one. The AppImage runtime sets
/// `APPDIR`, and the launcher it bundles points `LD_LIBRARY_PATH`, `PATH`, `XDG_DATA_DIRS`, the
/// GTK and GIO module paths, and others at it.
fn appimage_mount() -> Option<PathBuf> {
    let mount = PathBuf::from(std::env::var_os("APPDIR")?);
    mount.is_absolute().then_some(mount)
}

/// `value` without its `:`-separated entries at or below `mount`, or `None` when it has none.
fn without_mount_entries(value: &str, mount: &Path) -> Option<String> {
    let (inside, outside): (Vec<&str>, Vec<&str>) = value
        .split(':')
        .partition(|entry| Path::new(entry).starts_with(mount));
    (!inside.is_empty()).then(|| outside.join(":"))
}

/// The variables to change, and their values, so a program the app starts sees the host's
/// environment rather than the AppImage's: each one that names the mount loses those entries,
/// and one left empty is to be removed. Every other variable stays as the app has it.
fn host_overrides(
    vars: impl IntoIterator<Item = (OsString, OsString)>,
    mount: &Path,
) -> HashMap<String, String> {
    vars.into_iter()
        .filter_map(|(name, value)| {
            let value = without_mount_entries(value.to_str()?, mount)?;
            Some((name.into_string().ok()?, value))
        })
        .collect()
}

/// What a host program needs changed in the app's environment: empty outside an AppImage.
/// Inside one, the bundled libraries come from an older distribution than the host's programs
/// were built for, and a host program that loads them fails, as the system `cut` does on
/// Ubuntu 26.04 against the bundled `libsystemd.so.0` (issue #2250).
pub fn host_env_overrides() -> HashMap<String, String> {
    appimage_mount().map_or_else(HashMap::new, |mount| {
        host_overrides(std::env::vars_os(), &mount)
    })
}

/// Starts `command` with the host's environment, as `host_env_overrides` describes it.
pub fn use_host_env(command: &mut Command) -> &mut Command {
    for (name, value) in host_env_overrides() {
        if value.is_empty() {
            command.env_remove(name);
        } else {
            command.env(name, value);
        }
    }
    command
}

/// The app's whole environment as a host program gets it, `host_env_overrides` applied, for a
/// command that can only set variables, such as the shell plugin's, after `env_clear`.
pub fn host_env() -> Vec<(OsString, OsString)> {
    with_overrides(std::env::vars_os(), &host_env_overrides())
}

/// The `PATH` a host program searches, outside the AppImage's own folders.
pub fn host_path() -> String {
    host_env_overrides()
        .remove("PATH")
        .or_else(|| std::env::var("PATH").ok())
        .unwrap_or_default()
}

/// `vars` with each overridden variable changed, and dropped when its override is empty.
fn with_overrides(
    vars: impl IntoIterator<Item = (OsString, OsString)>,
    overrides: &HashMap<String, String>,
) -> Vec<(OsString, OsString)> {
    vars.into_iter()
        .filter_map(
            |(name, value)| match name.to_str().and_then(|key| overrides.get(key)) {
                Some(changed) if changed.is_empty() => None,
                Some(changed) => Some((name, OsString::from(changed))),
                None => Some((name, value)),
            },
        )
        .collect()
}

#[cfg(test)]
mod tests {
    use super::*;

    const MOUNT: &str = "/tmp/.mount_OpenPe1234";

    fn overrides(vars: &[(&str, &str)]) -> HashMap<String, String> {
        host_overrides(
            vars.iter()
                .map(|(name, value)| (OsString::from(name), OsString::from(value))),
            Path::new(MOUNT),
        )
    }

    #[test]
    fn strips_the_mount_from_search_paths_and_keeps_the_rest_in_order() {
        let changed = overrides(&[
            (
                "LD_LIBRARY_PATH",
                "/tmp/.mount_OpenPe1234/usr/lib/:/tmp/.mount_OpenPe1234/usr/lib64/:/opt/lib:/usr/lib",
            ),
            (
                "PATH",
                "/tmp/.mount_OpenPe1234/usr/bin/:/home/me/.bun/bin:/usr/bin",
            ),
        ]);
        assert_eq!(changed["LD_LIBRARY_PATH"], "/opt/lib:/usr/lib");
        assert_eq!(changed["PATH"], "/home/me/.bun/bin:/usr/bin");
    }

    #[test]
    fn empties_a_variable_that_only_names_the_mount() {
        let changed = overrides(&[
            (
                "GIO_MODULE_DIR",
                "/tmp/.mount_OpenPe1234//usr/lib/gio/modules",
            ),
            ("APPDIR", MOUNT),
        ]);
        assert_eq!(changed["GIO_MODULE_DIR"], "");
        assert_eq!(changed["APPDIR"], "");
    }

    #[test]
    fn gives_a_host_program_the_app_environment_without_the_mount() {
        let vars = [
            ("HOME", "/home/me"),
            ("PATH", "/tmp/.mount_OpenPe1234/usr/bin:/usr/bin"),
            ("APPDIR", MOUNT),
        ];
        let env = with_overrides(
            vars.map(|(name, value)| (OsString::from(name), OsString::from(value))),
            &overrides(&vars),
        );
        assert_eq!(
            env,
            [
                (OsString::from("HOME"), OsString::from("/home/me")),
                (OsString::from("PATH"), OsString::from("/usr/bin")),
            ]
        );
    }

    #[test]
    fn leaves_variables_that_do_not_name_the_mount() {
        let changed = overrides(&[
            ("HOME", "/home/me"),
            ("GTK_THEME", "Adwaita:dark"),
            (
                "LD_LIBRARY_PATH",
                "/tmp/.mount_OpenPe12345/usr/lib:/usr/lib",
            ),
        ]);
        assert!(changed.is_empty());
    }
}
