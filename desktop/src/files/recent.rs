//! The recent files the native menu lists.

use std::io::ErrorKind;
use std::path::{Path, PathBuf};

use tauri_plugin_fs::FilePath;

use crate::menu::{update_app_menu, MenuError};

#[tauri::command]
pub fn set_recent_files(app: tauri::AppHandle, paths: Vec<String>) -> Result<(), MenuError> {
    update_app_menu(&app, |inputs| inputs.recent_files = paths)
}

/// Each recent file's path as the Open dialog gives it, or none for one the system says is gone. On
/// Windows that drops the verbatim `\\?\` prefix unless the path needs it. A path it cannot look up
/// for another reason, such as a folder without permission, is not gone, and a slow drive stalls a
/// worker, not the window.
#[tauri::command]
pub async fn check_recent_files(paths: Vec<String>) -> tauri::Result<Vec<Option<String>>> {
    tauri::async_runtime::spawn_blocking(move || {
        paths
            .into_iter()
            .map(|path| {
                let path = PathBuf::from(path);
                (!is_missing(&path)).then(|| FilePath::Path(path).simplified().to_string())
            })
            .collect()
    })
    .await
}

fn is_missing(path: &Path) -> bool {
    matches!(std::fs::metadata(path), Err(error) if error.kind() == ErrorKind::NotFound)
}

#[cfg(test)]
mod tests {
    use super::{check_recent_files, is_missing};

    #[test]
    fn answers_none_for_the_recent_files_that_are_gone() {
        let dir = tempfile::tempdir().unwrap();
        let kept = dir.path().join("kept.fig");
        std::fs::write(&kept, b"").unwrap();
        let deleted = dir.path().join("deleted.fig");
        let path = |file: &std::path::Path| file.to_string_lossy().into_owned();

        let checked =
            tauri::async_runtime::block_on(check_recent_files(vec![path(&kept), path(&deleted)]))
                .unwrap();
        assert_eq!(checked, [Some(path(&kept)), None]);
    }

    #[cfg(windows)]
    #[test]
    fn answers_a_verbatim_path_without_its_prefix() {
        let dir = tempfile::tempdir().unwrap();
        let file = dir.path().join("kept.fig");
        std::fs::write(&file, b"").unwrap();
        let verbatim = file.canonicalize().unwrap().to_string_lossy().into_owned();
        let plain = verbatim.strip_prefix(r"\\?\").unwrap().to_owned();

        let checked = tauri::async_runtime::block_on(check_recent_files(vec![verbatim])).unwrap();
        assert_eq!(checked, [Some(plain)]);
    }

    #[test]
    fn reports_only_paths_that_are_not_found() {
        let dir = tempfile::tempdir().unwrap();
        let kept = dir.path().join("kept.fig");
        std::fs::write(&kept, b"").unwrap();

        assert!(!is_missing(&kept));
        assert!(is_missing(&dir.path().join("deleted.fig")));
    }
}
