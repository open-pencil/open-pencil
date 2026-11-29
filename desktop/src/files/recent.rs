//! The recent files the native menu lists.

use std::io::ErrorKind;
use std::path::Path;

use crate::menu::update_app_menu;

#[tauri::command]
pub fn set_recent_files(app: tauri::AppHandle, paths: Vec<String>) -> Result<(), String> {
    update_app_menu(&app, |inputs| inputs.recent_files = paths)
}

/// The recent files the system says are gone. A path it cannot look up for another reason, such as
/// a folder without permission, is not reported, and a slow drive stalls a worker, not the window.
#[tauri::command]
pub async fn missing_recent_files(paths: Vec<String>) -> Result<Vec<String>, String> {
    tauri::async_runtime::spawn_blocking(move || {
        paths
            .into_iter()
            .filter(|path| is_missing(Path::new(path)))
            .collect()
    })
    .await
    .map_err(|error| error.to_string())
}

fn is_missing(path: &Path) -> bool {
    matches!(std::fs::metadata(path), Err(error) if error.kind() == ErrorKind::NotFound)
}

#[cfg(test)]
mod tests {
    use super::is_missing;

    #[test]
    fn reports_only_paths_that_are_not_found() {
        let dir = std::env::temp_dir().join(format!("op-recent-{}", std::process::id()));
        std::fs::create_dir_all(&dir).unwrap();
        let kept = dir.join("kept.fig");
        std::fs::write(&kept, b"").unwrap();

        assert!(!is_missing(&kept));
        assert!(is_missing(&dir.join("deleted.fig")));

        std::fs::remove_dir_all(&dir).unwrap();
    }
}
