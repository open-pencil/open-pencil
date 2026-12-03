//! Which files the editor may read and write. The editor reaches a file only once the person
//! gave it: picked in an Open or Save dialog, opened from the system, or allowed in the
//! permission window when an agent asked. Those grants are kept in the app's data folder and
//! given again at the next launch, so recent files and open tabs still open.

use parking_lot::Mutex;
use std::path::{Component, Path, PathBuf};
use tauri::{AppHandle, Manager, Runtime};
use tauri_plugin_fs::FsExt;

use super::is_image_extension;

/// Where the grants are kept, in the app's data folder.
const GRANTS_FILE: &str = "file-grants.json";
/// How many grants are kept, newest first; older ones are given up.
const MAX_GRANTS: usize = 2000;
/// The partial file a save writes before moving it over the document.
const SAVING_SUFFIX: &str = ".saving";

/// The files besides images a document may name beside itself: a `.pen` document's fonts and the
/// documents it imports, and a page's icons, stylesheets, and fonts. Anything else beside it stays
/// out of reach.
const OTHER_ASSET_EXTENSIONS: &[&str] =
    &["bmp", "ico", "ttf", "otf", "woff", "woff2", "css", "pen"];

#[derive(Default)]
pub struct FileGrants {
    paths: Mutex<Vec<String>>,
}

fn grants_file<R: Runtime>(app: &AppHandle<R>) -> Option<PathBuf> {
    app.path()
        .app_data_dir()
        .ok()
        .map(|dir| dir.join(GRANTS_FILE))
}

/// Gives the editor the files granted before, and keeps every new grant.
pub fn restore<R: Runtime>(app: &AppHandle<R>) {
    let saved: Vec<String> = grants_file(app)
        .and_then(|file| std::fs::read(file).ok())
        .and_then(|bytes| serde_json::from_slice(&bytes).ok())
        .unwrap_or_default();
    let scope = app.fs_scope();
    for path in &saved {
        let path = Path::new(path);
        let _ = if path.is_dir() {
            scope.allow_directory(path, false)
        } else {
            scope.allow_file(path)
        };
    }
    *app.state::<FileGrants>().paths.lock() = saved;

    let handle = app.clone();
    scope.listen(move |event| {
        let tauri::fs::Event::PathAllowed(path) = event else {
            return;
        };
        let grants = handle.state::<FileGrants>();
        let mut paths = grants.paths.lock();
        if !remember(&mut paths, path.to_string_lossy().into_owned()) {
            return;
        }
        if let (Some(file), Ok(json)) = (grants_file(&handle), serde_json::to_vec(&*paths)) {
            if let Err(error) = keep(&file, &json) {
                eprintln!("[grants] could not keep the file grants: {error}");
            }
        }
    });
}

/// Puts `path` first among the grants, once, keeping the newest `MAX_GRANTS`; false when it is
/// not kept. A save's partial file has a name of its own each time, and is gone once it is moved.
fn remember(paths: &mut Vec<String>, path: String) -> bool {
    if path.ends_with(SAVING_SUFFIX) {
        return false;
    }
    paths.retain(|kept| kept != &path);
    paths.insert(0, path);
    paths.truncate(MAX_GRANTS);
    true
}

/// Writes the grants beside the file and moves them over it, so a write that fails partway leaves
/// the grants kept before; the app's data folder may not exist yet on a fresh profile.
fn keep(file: &Path, json: &[u8]) -> std::io::Result<()> {
    if let Some(dir) = file.parent() {
        std::fs::create_dir_all(dir)?;
    }
    let mut partial = file.as_os_str().to_owned();
    partial.push(".partial");
    std::fs::write(&partial, json)?;
    std::fs::rename(&partial, file)
}

/// Refuses a webview other than the editor's, by its label.
pub(crate) fn from_editor(label: &str) -> Result<(), String> {
    if label == "main" {
        Ok(())
    } else {
        Err("Only the editor reaches documents.".to_owned())
    }
}

fn granted<R: Runtime>(app: &AppHandle<R>, path: &Path) -> Result<(), String> {
    if app.fs_scope().is_allowed(path) {
        Ok(())
    } else {
        Err(format!("forbidden path: {}", path.display()))
    }
}

/// Gives the editor a file, as the Open dialog would, for native tests that cannot answer one.
#[cfg(feature = "native-test")]
#[tauri::command]
pub fn native_test_allow_file<R: Runtime>(app: AppHandle<R>, path: PathBuf) -> Result<(), String> {
    app.fs_scope().allow_file(path).map_err(|e| e.to_string())
}

/// The partial file a save to `path` writes, which the editor may then write and move over the
/// document. `path` must be a file the editor was given.
#[tauri::command]
pub fn allow_save_partial<R: Runtime>(
    app: AppHandle<R>,
    webview: tauri::Webview<R>,
    path: PathBuf,
) -> Result<PathBuf, String> {
    from_editor(webview.label())?;
    granted(&app, &path)?;
    let mut bytes = [0u8; 4];
    getrandom::fill(&mut bytes).map_err(|e| e.to_string())?;
    let mut name = path.as_os_str().to_owned();
    name.push(format!(".{}{SAVING_SUFFIX}", hex::encode(bytes)));
    let partial = PathBuf::from(name);
    app.fs_scope()
        .allow_file(&partial)
        .map_err(|e| e.to_string())?;
    Ok(partial)
}

/// The asset a document opened from `document` names relative to itself, read from the
/// document's folder only: a path that leaves the folder, passes a link or a hidden name, or is
/// not an image, a font, a stylesheet, or an imported `.pen` reads as no bytes.
#[tauri::command]
pub async fn read_document_asset<R: Runtime>(
    app: AppHandle<R>,
    webview: tauri::Webview<R>,
    document: PathBuf,
    relative: String,
) -> Result<tauri::ipc::Response, String> {
    from_editor(webview.label())?;
    granted(&app, &document)?;
    let bytes = match asset_path(&document, &relative) {
        Some(target) => tauri::async_runtime::spawn_blocking(move || std::fs::read(target))
            .await
            .map_err(|e| e.to_string())?
            .unwrap_or_default(),
        None => Vec::new(),
    };
    Ok(tauri::ipc::Response::new(bytes))
}

/// Where an asset named `relative` beside `document` is, if it may be read.
fn asset_path(document: &Path, relative: &str) -> Option<PathBuf> {
    let folder = document.parent()?;
    let mut target = folder.to_path_buf();
    for component in Path::new(relative).components() {
        match component {
            Component::Normal(part) => {
                if part.to_string_lossy().starts_with('.') {
                    return None;
                }
                target.push(part);
                // A link inside the folder could lead out of it.
                if std::fs::symlink_metadata(&target)
                    .map(|meta| meta.file_type().is_symlink())
                    .unwrap_or(false)
                {
                    return None;
                }
            }
            Component::CurDir => {}
            _ => return None,
        }
    }
    let extension = target.extension()?.to_string_lossy().to_ascii_lowercase();
    (is_image_extension(&extension) || OTHER_ASSET_EXTENSIONS.contains(&extension.as_str()))
        .then_some(target)
        .filter(|path| path.is_file())
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn remembers_each_grant_once_newest_first() {
        let mut paths = vec!["/a.fig".to_owned(), "/b.fig".to_owned()];
        assert!(remember(&mut paths, "/b.fig".to_owned()));
        assert_eq!(paths, ["/b.fig", "/a.fig"]);
        assert!(!remember(&mut paths, "/b.fig.1a2b3c4d.saving".to_owned()));
        assert_eq!(paths, ["/b.fig", "/a.fig"]);

        let mut full: Vec<String> = (0..MAX_GRANTS).map(|n| format!("/{n}.fig")).collect();
        assert!(remember(&mut full, "/new.fig".to_owned()));
        assert_eq!(full.len(), MAX_GRANTS);
        assert_eq!(full.first().map(String::as_str), Some("/new.fig"));
        assert!(!full.contains(&format!("/{}.fig", MAX_GRANTS - 1)));
    }

    #[test]
    fn reaches_documents_only_from_the_editor() {
        assert!(from_editor("main").is_ok());
        assert!(from_editor("permission").is_err());
        assert!(from_editor("updater").is_err());
    }

    #[test]
    fn keeps_grants_in_a_folder_it_makes() {
        let dir = std::env::temp_dir().join(format!("op-grants-{}", std::process::id()));
        let file = dir.join("data").join(GRANTS_FILE);
        keep(&file, b"[\"/a.fig\"]").unwrap();
        keep(&file, b"[\"/b.fig\"]").unwrap();
        assert_eq!(std::fs::read(&file).unwrap(), b"[\"/b.fig\"]");
        assert_eq!(
            std::fs::read_dir(file.parent().unwrap()).unwrap().count(),
            1
        );
        std::fs::remove_dir_all(&dir).unwrap();
    }

    #[test]
    fn reads_only_assets_inside_the_documents_folder() {
        let dir = std::env::temp_dir().join(format!("op-assets-{}", std::process::id()));
        std::fs::create_dir_all(dir.join("images")).unwrap();
        std::fs::create_dir_all(dir.join(".hidden")).unwrap();
        for file in ["images/a.png", "notes.txt", ".hidden/b.png", "c.PNG"] {
            std::fs::write(dir.join(file), b"x").unwrap();
        }
        let document = dir.join("design.pen");
        assert_eq!(
            asset_path(&document, "images/a.png"),
            Some(dir.join("images/a.png"))
        );
        assert_eq!(asset_path(&document, "./c.PNG"), Some(dir.join("c.PNG")));
        for refused in [
            "notes.txt",
            ".hidden/b.png",
            "../a.png",
            "/etc/hosts",
            "images/missing.png",
        ] {
            assert_eq!(asset_path(&document, refused), None, "{refused}");
        }
        #[cfg(unix)]
        {
            std::os::unix::fs::symlink(dir.join("images"), dir.join("linked")).unwrap();
            assert_eq!(asset_path(&document, "linked/a.png"), None);
        }
        std::fs::remove_dir_all(&dir).unwrap();
    }
}
