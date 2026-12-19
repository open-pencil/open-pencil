//! The documents the editor has open, so the page WebKit loads again after it ends the editor's
//! page process opens them again, as it would after the person opened them.

use std::collections::HashSet;
use std::path::{Path, PathBuf};
use std::sync::Mutex;

use tauri::{AppHandle, Manager, Runtime};
use tauri_plugin_fs::FsExt;

use super::{PendingOpen, PendingOpenFile};
use crate::files::grants::from_editor;

/// The files of the documents the editor last said it has open.
#[derive(Default)]
pub struct OpenDocuments(Mutex<Vec<PathBuf>>);

/// The editor's open documents that have a file, in tab order; it says so each time they change.
#[tauri::command]
pub fn remember_open_documents<R: Runtime>(
    state: tauri::State<'_, OpenDocuments>,
    webview: tauri::Webview<R>,
    paths: Vec<PathBuf>,
) -> Result<(), String> {
    from_editor(webview.label())?;
    if let Ok(mut open) = state.0.lock() {
        *open = paths;
    }
    Ok(())
}

/// The files to open again, in order and once each: only absolute paths to files still there
/// that the editor may still read, so a page cannot reach a file through this it was never given.
#[cfg_attr(
    all(not(target_os = "macos"), not(test)),
    expect(
        dead_code,
        reason = "only macOS reloads the page after WebKit ends its process"
    )
)]
fn reopenable(paths: Vec<PathBuf>, allowed: impl Fn(&Path) -> bool) -> Vec<PathBuf> {
    let mut seen = HashSet::new();
    paths
        .into_iter()
        .filter(|path| {
            path.is_absolute() && path.is_file() && allowed(path) && seen.insert(path.clone())
        })
        .collect()
}

/// Queues the documents the ended page had open for the page that replaces it, which takes them
/// as files the system asked it to open. Returns how many were queued.
#[cfg_attr(
    not(target_os = "macos"),
    expect(
        dead_code,
        reason = "only macOS reloads the page after WebKit ends its process"
    )
)]
pub fn queue_reopen<R: Runtime>(app: &AppHandle<R>) -> usize {
    let remembered = app
        .state::<OpenDocuments>()
        .0
        .lock()
        .map(|mut open| std::mem::take(&mut *open))
        .unwrap_or_default();
    let scope = app.fs_scope();
    let files: Vec<PendingOpenFile> = reopenable(remembered, |path| scope.is_allowed(path))
        .into_iter()
        .map(|path| PendingOpenFile {
            path: path.to_string_lossy().into_owned(),
            node: None,
            deep_link: false,
        })
        .collect();
    let count = files.len();
    if let Ok(mut pending) = app.state::<PendingOpen>().0.lock() {
        pending.extend(files);
    }
    count
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::launch::temp_tree::TempTree;

    #[test]
    fn reopens_only_files_the_editor_may_still_read() {
        let tree = TempTree::new();
        let granted = tree.file("granted/a.fig");
        let other = tree.file("elsewhere/secret.fig");
        let allowed = |path: &Path| path.starts_with(tree.path().join("granted"));
        assert_eq!(
            reopenable(vec![granted.clone(), other], allowed),
            vec![granted]
        );
    }

    #[test]
    fn reopens_each_file_once_in_tab_order() {
        let tree = TempTree::new();
        let a = tree.file("a.fig");
        let b = tree.file("b.fig");
        assert_eq!(
            reopenable(vec![b.clone(), a.clone(), b.clone()], |_| true),
            vec![b, a]
        );
    }

    #[test]
    fn never_reopens_a_file_that_is_gone() {
        let tree = TempTree::new();
        let kept = tree.file("kept.fig");
        let gone = tree.path().join("gone.fig");
        assert_eq!(reopenable(vec![gone, kept.clone()], |_| true), vec![kept]);
    }

    #[test]
    fn never_reopens_a_relative_path() {
        let tree = TempTree::new();
        tree.file("a.fig");
        assert!(reopenable(vec![PathBuf::from("a.fig")], |_| true).is_empty());
    }
}
