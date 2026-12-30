//! The native half of the MCP file policy. The server sends canonical absolute document paths.

use serde::{Deserialize, Serialize};
use std::io::ErrorKind;
use std::path::{Component, Path, PathBuf};
use tauri::{AppHandle, Manager, Runtime};
use tauri_plugin_dialog::{DialogExt, MessageDialogButtons};

#[derive(Clone, Debug, PartialEq, Eq, Deserialize, Serialize)]
pub struct Directory {
    pub path: PathBuf,
    pub trusted: bool,
}

impl Directory {
    pub fn canonical(&self) -> Result<Self, String> {
        if !self.path.is_absolute() || !self.path.is_dir() {
            return Err(format!("Not an absolute MCP directory: {:?}", self.path));
        }
        Ok(Self {
            path: self.path.canonicalize().map_err(|e| e.to_string())?,
            trusted: self.trusted,
        })
    }
}

/// What trust in a folder grants, as `consent` reads it: raised when it grants more, so earlier
/// approvals are asked for again.
const TRUST_GRANT: u32 = 3;

/// Match the entire policy: dropping an untrusted subfolder must not silently expand a grant.
fn approved_policy(file: &Path, policy: &[u8]) -> std::io::Result<bool> {
    match std::fs::read(file) {
        Ok(bytes) => Ok(bytes == policy),
        Err(e) if e.kind() == ErrorKind::NotFound => Ok(false),
        Err(e) => Err(e),
    }
}

fn trust_dir<R: Runtime>(app: &AppHandle<R>) -> Result<PathBuf, String> {
    // The global fs:scope denies the editor this directory, including its partial file.
    Ok(app
        .path()
        .app_data_dir()
        .map_err(|e| e.to_string())?
        .join("mcp-directory-trust"))
}

/// Asks in the system dialog about each folder the editor wants trusted and the person has not
/// confirmed yet, and keeps the folders confirmed. Answers the folders refused, as the editor
/// named them, so it turns their trust off and the server starts with them untrusted.
#[tauri::command]
pub async fn mcp_trust_directories<R: Runtime>(
    app: AppHandle<R>,
    webview: tauri::Webview<R>,
    capabilities: tauri::State<'_, crate::capabilities::DesktopCapabilities>,
    directories: Vec<Directory>,
) -> Result<Vec<PathBuf>, String> {
    super::from_editor(&webview, &capabilities)?;
    let roots = directories
        .iter()
        .map(Directory::canonical)
        .collect::<Result<Vec<_>, _>>()?;
    let refused = authorize(&trust_dir(&app)?, &roots, async |path| {
        let (send, answer) = tokio::sync::oneshot::channel();
        app.dialog()
            .message(format!("Allow MCP clients to open and save documents, to use PNG, JPEG, and WebP images, and to export images, SVG, and PDF files, without asking in this folder and its subfolders? They may overwrite such files there.\n\n{path:?}"))
            .title("Trust MCP directory?")
            .buttons(MessageDialogButtons::YesNo)
            .show(move |allowed| { let _ = send.send(allowed); });
        answer.await == Ok(true)
    })
    .await?;
    // The same order as `roots`, which `canonical` kept.
    Ok(directories
        .into_iter()
        .zip(roots)
        .filter(|(_, root)| refused.contains(&root.path))
        .map(|(asked, _)| asked.path)
        .collect())
}

/// Whether the person confirmed trust in exactly these folders, which the server starts with.
pub fn check<R: Runtime>(app: &AppHandle<R>, roots: &[Directory]) -> Result<(), String> {
    if confirmed(&trust_dir(app)?, roots)? {
        Ok(())
    } else {
        Err("Trust in an MCP folder was not confirmed.".to_owned())
    }
}

fn policy(roots: &[Directory]) -> Result<Vec<u8>, String> {
    // The grant's version goes with the folders: trust approved when it covered less is asked
    // for again (exports joined documents in version 2, image reads in version 3).
    serde_json::to_vec(&(TRUST_GRANT, roots)).map_err(|e| e.to_string())
}

fn confirmed(dir: &Path, roots: &[Directory]) -> Result<bool, String> {
    if !roots.iter().any(|r| r.trusted) {
        return Ok(true);
    }
    approved_policy(&dir.join("policy.json"), &policy(roots)?).map_err(|e| e.to_string())
}

/// Asks about each trusted folder not confirmed already and stores the folders with the refused
/// ones untrusted; answers the refused folders.
async fn authorize<F: std::future::Future<Output = bool> + Send>(
    dir: &Path,
    roots: &[Directory],
    confirm_path: impl Fn(PathBuf) -> F,
) -> Result<Vec<PathBuf>, String> {
    if roots.iter().any(|r| r.trusted) && confirmed(dir, roots)? {
        return Ok(Vec::new());
    }
    let mut kept = roots.to_vec();
    let mut refused: Vec<PathBuf> = Vec::new();
    let mut allowed: Vec<PathBuf> = Vec::new();
    for root in kept.iter_mut().filter(|r| r.trusted) {
        // Two entries can name one folder, as through a link: it is asked about once.
        if allowed.contains(&root.path) {
            continue;
        }
        if refused.contains(&root.path) || !confirm_path(root.path.clone()).await {
            root.trusted = false;
            if !refused.contains(&root.path) {
                refused.push(root.path.clone());
            }
        } else {
            allowed.push(root.path.clone());
        }
    }
    let file = dir.join("policy.json");
    if !kept.iter().any(|r| r.trusted) {
        return match std::fs::remove_file(file) {
            Ok(()) => Ok(refused),
            Err(e) if e.kind() == ErrorKind::NotFound => Ok(refused),
            Err(e) => Err(e.to_string()),
        };
    }
    std::fs::create_dir_all(dir).map_err(|e| e.to_string())?;
    let partial = dir.join("policy.partial");
    std::fs::write(&partial, policy(&kept)?)
        .and_then(|()| std::fs::rename(partial, file))
        .map_err(|e| e.to_string())?;
    Ok(refused)
}

#[derive(PartialEq, Eq, Debug)]
pub enum Consent {
    Allow,
    Ask,
    Deny,
}

/// Whether `tool` may use `path` without asking: a document tool on a document file in a trusted
/// folder, an image fill reading a PNG, JPEG, or WebP file, or an export of an image, SVG, or PDF
/// into a file named for the format it writes, so no export lands unasked in a file that is code.
/// `mime_type` is what an image export wrote, as the server says.
pub fn consent(roots: &[Directory], mime_type: Option<&str>, tool: &str, path: &Path) -> Consent {
    if super::mcp::editor_opens(tool) {
        // Only opening needs the file to exist; the other document tools may write a new one.
        let decided = folder_consent(roots, path, tool != "open_document");
        // Allowing gives the editor the file before it checks the name, and the grant outlives a
        // refused save: trust spares only a document file the question, never a file that is code.
        let documents = if tool == "open_document" {
            OPENED_DOCUMENTS
        } else {
            SAVED_DOCUMENTS
        };
        return if decided == Consent::Allow && !named_for(path, documents) {
            Consent::Ask
        } else {
            decided
        };
    }
    // Trust only spares a file the question: one it does not cover is asked about as before.
    if named_for(path, unasked_extensions(tool, mime_type))
        && folder_consent(roots, path, true) == Consent::Allow
    {
        Consent::Allow
    } else {
        Consent::Ask
    }
}

/// The documents the editor saves, by kind (`DOCUMENT_EXTENSIONS` in
/// `packages/core/src/io/formats.ts`).
const SAVED_DOCUMENTS: &[&str] = &["fig", "jam", "deck"];

/// The documents the desktop app opens: those it saves and the files it is associated with
/// (`fileAssociations` in `desktop/tauri.conf.json`).
const OPENED_DOCUMENTS: &[&str] = &[
    "fig", "jam", "deck", "pen", "sketch", "drawio", "dio", "mmd", "mermaid",
];

/// Whether `path`'s extension is one of `extensions`, in any case.
fn named_for(path: &Path, extensions: &[&str]) -> bool {
    path.extension()
        .and_then(|extension| extension.to_str())
        .is_some_and(|extension| {
            extensions
                .iter()
                .any(|known| known.eq_ignore_ascii_case(extension))
        })
}

/// The file extensions a tool may use without asking: the images an image fill reads, and what an
/// export writes, by its format.
fn unasked_extensions(tool: &str, mime_type: Option<&str>) -> &'static [&'static str] {
    match (tool, mime_type) {
        ("set_image_fill", _) => &["png", "jpg", "jpeg", "webp"],
        ("export_svg", _) => &["svg"],
        ("export_pdf", _) => &["pdf"],
        ("export_image", Some("image/png")) => &["png"],
        ("export_image", Some("image/jpeg")) => &["jpg", "jpeg"],
        ("export_image", Some("image/webp")) => &["webp"],
        _ => &[],
    }
}

/// How the folders treat `path`: the innermost folder holding it decides, allowing it when
/// trusted and asking when not, and a path outside them all or through a link is refused.
fn folder_consent(roots: &[Directory], path: &Path, may_be_new: bool) -> Consent {
    let Some(target) = document_path(path, may_be_new) else {
        return Consent::Deny;
    };
    if roots.iter().any(|root| target == root.path) {
        return Consent::Deny;
    }
    let innermost = roots
        .iter()
        .filter(|root| target.starts_with(&root.path))
        .max_by_key(|root| root.path.components().count());
    match innermost {
        Some(root) if root.trusted => Consent::Allow,
        Some(_) => Consent::Ask,
        None => Consent::Deny,
    }
}

/// A new save can have missing parents, but a dangling link is never a missing component.
fn document_path(path: &Path, saving: bool) -> Option<PathBuf> {
    if !path.is_absolute() || path.components().any(|c| c == Component::ParentDir) {
        return None;
    }
    let mut target = None;
    for part in path.ancestors() {
        match std::fs::symlink_metadata(part) {
            Ok(meta) => {
                if meta.file_type().is_symlink()
                    || (part == path && !meta.is_file())
                    || (part != path && !meta.is_dir())
                {
                    return None;
                }
                if target.is_none() {
                    let mut resolved = part.canonicalize().ok()?;
                    if part != path {
                        resolved.push(path.strip_prefix(part).ok()?);
                    }
                    target = Some(resolved);
                }
            }
            Err(e) if saving && e.kind() == ErrorKind::NotFound && target.is_none() => (),
            Err(_) => return None,
        }
    }
    target
}

#[cfg(test)]
mod tests {
    use super::*;
    use std::fs;

    fn directory(path: &Path, trusted: bool) -> Directory {
        Directory {
            path: path.canonicalize().unwrap(),
            trusted,
        }
    }

    /// A folder at `base`, and one inside it.
    fn work_folders(base: &Path) -> (PathBuf, PathBuf) {
        let folder = base.canonicalize().unwrap().join("work");
        let nested = folder.join("private");
        fs::create_dir_all(&nested).unwrap();
        (folder, nested)
    }

    #[test]
    fn approves_only_document_tools_in_exclusively_trusted_roots() {
        let temp = tempfile::tempdir().unwrap();
        let (folder, nested) = work_folders(temp.path());
        let file = folder.join("open.fig");
        fs::write(&file, b"design").unwrap();
        let mut roots = [directory(&folder, true), directory(&nested, false)];
        assert_eq!(
            consent(&roots, None, "open_document", &file),
            Consent::Allow
        );
        let missing = folder.join("new/design.fig");
        for tool in ["save_document", "create_document", "close_document"] {
            assert_eq!(consent(&roots, None, tool, &file), Consent::Allow);
            assert_eq!(consent(&roots, None, tool, &missing), Consent::Allow);
        }
        assert_eq!(
            consent(&roots, None, "open_document", &missing),
            Consent::Deny
        );
        // A file that is no document, such as code, is asked about even in a trusted folder.
        let code = folder.join("src/main.ts");
        fs::create_dir_all(code.parent().unwrap()).unwrap();
        fs::write(&code, b"code").unwrap();
        for tool in [
            "open_document",
            "save_document",
            "create_document",
            "close_document",
        ] {
            assert_eq!(consent(&roots, None, tool, &code), Consent::Ask);
        }
        let sketch = folder.join("import.sketch");
        fs::write(&sketch, b"sketch").unwrap();
        assert_eq!(
            consent(&roots, None, "open_document", &sketch),
            Consent::Allow
        );
        assert_eq!(
            consent(&roots, None, "save_document", &sketch),
            Consent::Ask
        );
        for path in [
            folder.with_file_name("work-extra").join("new.fig"),
            folder.join("../outside.fig"),
            folder.clone(),
        ] {
            assert_eq!(consent(&roots, None, "save_document", &path), Consent::Deny);
        }
        let private = nested.join("new.fig");
        for _ in 0..2 {
            assert_eq!(
                consent(&roots, None, "save_document", &private),
                Consent::Ask
            );
            roots.reverse();
        }
        // The innermost folder decides, so a trusted folder inside an untrusted one is trusted.
        roots[0].trusted = false;
        roots[1].trusted = true;
        for _ in 0..2 {
            assert_eq!(
                consent(&roots, None, "save_document", &private),
                Consent::Allow
            );
            assert_eq!(consent(&roots, None, "save_document", &file), Consent::Ask);
            roots.reverse();
        }
    }

    #[test]
    fn approves_an_export_only_into_a_file_of_the_format_it_writes() {
        let temp = tempfile::tempdir().unwrap();
        let (folder, nested) = work_folders(temp.path());
        let roots = [directory(&folder, true), directory(&nested, false)];
        let png = Some("image/png");
        let at = |path: &str| folder.join(path);
        for (mime, tool, path) in [
            (png, "export_image", "shots/home.png"),
            (Some("image/jpeg"), "export_image", "shots/home.jpg"),
            (Some("image/jpeg"), "export_image", "shots/home.JPEG"),
            (Some("image/webp"), "export_image", "shots/home.webp"),
            (None, "export_svg", "icons/logo.svg"),
            (None, "export_pdf", "deck.pdf"),
            (None, "set_image_fill", "shots/photo.png"),
            (None, "set_image_fill", "shots/photo.JPG"),
            (None, "set_image_fill", "shots/photo.jpeg"),
            (None, "set_image_fill", "shots/photo.webp"),
        ] {
            assert_eq!(
                consent(&roots, mime, tool, &at(path)),
                Consent::Allow,
                "{path}"
            );
        }
        // Text that could be code still asks, and so does an export named as another format.
        for (mime, tool, path) in [
            (png, "export_image", "src/main.ts"),
            (png, "export_image", "shots/home.jpg"),
            (png, "export_image", "shots/home"),
            (None, "export_image", "shots/home.png"),
            (None, "export_svg", "icons/logo.png"),
            (None, "get_jsx", "src/Home.tsx"),
            (None, "export_code", "src/Home.vue"),
            (None, "set_image_fill", "src/main.ts"),
            (None, "set_image_fill", "icons/logo.svg"),
        ] {
            assert_eq!(
                consent(&roots, mime, tool, &at(path)),
                Consent::Ask,
                "{path}"
            );
        }
        // Trust works as for documents, except that an export never stops at a refusal.
        assert_eq!(
            consent(&roots, png, "export_image", &nested.join("a.png")),
            Consent::Ask
        );
        assert_eq!(
            consent(&roots, png, "export_image", &folder.with_file_name("a.png")),
            Consent::Ask
        );
        assert_eq!(
            consent(&roots, png, "export_image", &at("../a.png")),
            Consent::Ask
        );
    }

    #[cfg(unix)]
    #[test]
    fn denies_both_existing_and_dangling_symlink_escapes() {
        use std::os::unix::fs::symlink;
        let temp = tempfile::tempdir().unwrap();
        let base = temp.path().canonicalize().unwrap();
        let root = base.join("work");
        let outside = base.join("outside");
        fs::create_dir(&root).unwrap();
        fs::create_dir(&outside).unwrap();
        fs::write(outside.join("old.fig"), b"x").unwrap();
        symlink(&outside, root.join("link")).unwrap();
        symlink(outside.join("missing.fig"), root.join("dangling.fig")).unwrap();
        let roots = [directory(&root, true)];
        for path in ["link/old.fig", "link/new/deep.fig", "dangling.fig"] {
            assert_eq!(
                consent(&roots, None, "save_document", &root.join(path)),
                Consent::Deny
            );
        }
    }

    #[tokio::test]
    async fn remembered_trust_requires_the_exact_native_approval() {
        let temp = tempfile::tempdir().unwrap();
        let store = temp.path().join("trust");
        let parent = directory(temp.path(), true);
        let mut subset = parent.clone();
        subset.path.push("private");
        subset.trusted = false;
        let roots = [parent.clone(), subset.clone()];
        // A refusal is answered, keeps nothing, and the server cannot start with that trust.
        let refused = authorize(&store, &roots, async |_| false).await.unwrap();
        assert_eq!(refused, std::slice::from_ref(&parent.path));
        assert!(!store.exists());
        assert!(!confirmed(&store, &roots).unwrap());
        let refused = authorize(&store, &roots, |path| {
            std::future::ready(path == parent.path)
        })
        .await
        .unwrap();
        assert!(refused.is_empty());
        assert!(confirmed(&store, &roots).unwrap());
        authorize(&store, &roots, async |_| {
            panic!("unchanged policy asked again")
        })
        .await
        .unwrap();
        // Dropping the untrusted subfolder widens the grant, so it is not confirmed.
        assert!(!confirmed(&store, std::slice::from_ref(&parent)).unwrap());
        let refused = authorize(&store, std::slice::from_ref(&parent), async |_| false)
            .await
            .unwrap();
        assert_eq!(refused, std::slice::from_ref(&parent.path));
        assert!(confirmed(&store, &[subset.clone()]).unwrap());
        authorize(&store, &[subset], async |_| {
            panic!("untrusted folder asked")
        })
        .await
        .unwrap();
        assert!(!confirmed(&store, &roots).unwrap());
    }

    #[tokio::test]
    async fn a_partial_refusal_keeps_the_folders_confirmed() {
        let temp = tempfile::tempdir().unwrap();
        let store = temp.path().join("trust");
        let first = temp.path().join("first");
        let second = temp.path().join("second");
        fs::create_dir_all(&first).unwrap();
        fs::create_dir_all(&second).unwrap();
        let roots = [directory(&first, true), directory(&second, true)];
        let refused = authorize(&store, &roots, |path| {
            std::future::ready(path == roots[0].path)
        })
        .await
        .unwrap();
        assert_eq!(refused, [roots[1].path.clone()]);
        let mut kept = roots.clone();
        kept[1].trusted = false;
        // What the editor starts the server with once it turned the refused trust off.
        assert!(confirmed(&store, &kept).unwrap());
        assert!(!confirmed(&store, &roots).unwrap());
    }

    #[tokio::test]
    async fn one_folder_named_twice_is_asked_about_once() {
        let temp = tempfile::tempdir().unwrap();
        let store = temp.path().join("trust");
        let work = directory(temp.path(), true);
        let roots = [work.clone(), work.clone()];
        let asked = std::sync::atomic::AtomicUsize::new(0);
        let refused = authorize(&store, &roots, async |_| {
            asked.fetch_add(1, std::sync::atomic::Ordering::Relaxed) > 0
        })
        .await
        .unwrap();
        assert_eq!(asked.into_inner(), 1);
        assert_eq!(refused, std::slice::from_ref(&work.path));
        // What the editor starts with once both entries' trust is off.
        let mut kept = roots.clone();
        kept.iter_mut().for_each(|root| root.trusted = false);
        assert!(confirmed(&store, &kept).unwrap());
    }

    #[tokio::test]
    async fn trust_approved_before_image_reads_counted_is_asked_again() {
        let temp = tempfile::tempdir().unwrap();
        let store = temp.path().join("trust");
        let roots = [directory(temp.path(), true)];
        // What a build that trusted documents and exports kept: version 2 with the folders.
        fs::create_dir_all(&store).unwrap();
        fs::write(
            store.join("policy.json"),
            serde_json::to_vec(&(2, &roots)).unwrap(),
        )
        .unwrap();
        assert!(!confirmed(&store, &roots).unwrap());
        let refused = authorize(&store, &roots, async |_| false).await.unwrap();
        assert_eq!(refused, [roots[0].path.clone()]);
    }
}
