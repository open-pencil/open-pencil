//! Documents and links a launch names in its arguments.

use std::path::{Path, PathBuf};

pub fn file_association_path(path: &Path) -> Option<PathBuf> {
    let path = path.canonicalize().ok()?;
    if !path.is_file() {
        return None;
    }
    let ext = path.extension()?.to_string_lossy().to_lowercase();
    matches!(
        ext.as_str(),
        "fig"
            | "jam"
            | "deck"
            | "aseprite"
            | "ase"
            | "pen"
            | "sketch"
            | "drawio"
            | "dio"
            | "mmd"
            | "mermaid"
    )
    .then_some(path)
}

fn path_from_arg(arg: String, cwd: &Path) -> Option<PathBuf> {
    if arg.starts_with('-') {
        return None;
    }

    if let Ok(url) = tauri::Url::parse(&arg) {
        if let Ok(path) = url.to_file_path() {
            return Some(path);
        }
    }

    let path = PathBuf::from(arg);
    Some(if path.is_absolute() {
        path
    } else {
        cwd.join(path)
    })
}

pub fn open_paths_from_args(args: Vec<String>, cwd: &Path) -> Vec<PathBuf> {
    args.into_iter()
        .filter_map(|arg| path_from_arg(arg, cwd))
        .filter_map(|path| file_association_path(&path))
        .collect()
}

/// `openpencil://` URLs among a second launch's arguments: Windows and Linux start a new
/// process for a link, and the single-instance plugin hands its arguments to this one.
#[cfg(all(
    any(target_os = "macos", windows, target_os = "linux"),
    not(feature = "native-test")
))]
pub fn deep_links_from_args(args: &[String]) -> Vec<url::Url> {
    args.iter()
        .filter(|arg| arg.starts_with("openpencil://"))
        .filter_map(|arg| url::Url::parse(arg).ok())
        .collect()
}

pub fn startup_open_paths() -> Vec<PathBuf> {
    let cwd = std::env::current_dir().unwrap_or_else(|_| PathBuf::from("."));
    open_paths_from_args(std::env::args().skip(1).collect(), &cwd)
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::launch::temp_tree::TempTree;

    #[test]
    fn opens_documents_named_by_relative_absolute_and_file_url_arguments() {
        let tree = TempTree::new();
        let design = tree.file("designs/a.fig");
        let notes = tree.file("notes.txt");
        let url = tauri::Url::from_file_path(&design).expect("a file URL");
        let args = vec![
            "--flag".to_string(),
            "designs/a.fig".to_string(),
            notes.to_string_lossy().into_owned(),
            "missing.fig".to_string(),
            url.to_string(),
        ];

        let design = design.canonicalize().expect("the design exists");
        assert_eq!(
            open_paths_from_args(args, tree.path()),
            vec![design.clone(), design]
        );
    }
}
