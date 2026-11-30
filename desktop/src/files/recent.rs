//! The recent files the native menu lists.

use std::io::ErrorKind;
use std::path::Path;

use crate::menu::{update_app_menu, MenuError};

#[tauri::command]
pub fn set_recent_files(app: tauri::AppHandle, paths: Vec<String>) -> Result<(), MenuError> {
    update_app_menu(&app, |inputs| inputs.recent_files = paths)
}

/// The recent files the system says are gone. A path it cannot look up for another reason, such as
/// a folder without permission, is not reported, and a slow drive stalls a worker, not the window.
#[tauri::command]
pub async fn missing_recent_files(paths: Vec<String>) -> tauri::Result<Vec<String>> {
    tauri::async_runtime::spawn_blocking(move || {
        paths
            .into_iter()
            .filter(|path| is_missing(Path::new(path)))
            .collect()
    })
    .await
}

fn is_missing(path: &Path) -> bool {
    matches!(std::fs::metadata(path), Err(error) if error.kind() == ErrorKind::NotFound)
}

#[cfg(test)]
mod tests {
    use super::{is_missing, missing_recent_files};

    #[test]
    fn lists_only_the_recent_files_that_are_gone() {
        let dir = tempfile::tempdir().unwrap();
        let kept = dir.path().join("kept.fig");
        std::fs::write(&kept, b"").unwrap();
        let deleted = dir.path().join("deleted.fig");
        let path = |file: &std::path::Path| file.to_string_lossy().into_owned();

        let missing =
            tauri::async_runtime::block_on(missing_recent_files(vec![path(&kept), path(&deleted)]))
                .unwrap();
        assert_eq!(missing, [path(&deleted)]);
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
