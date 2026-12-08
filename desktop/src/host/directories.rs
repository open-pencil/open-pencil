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

/// Match the entire policy: dropping an untrusted subfolder must not silently expand a grant.
fn approved_policy(file: &Path, policy: &[u8]) -> std::io::Result<bool> {
    match std::fs::read(file) {
        Ok(bytes) => Ok(bytes == policy),
        Err(e) if e.kind() == ErrorKind::NotFound => Ok(false),
        Err(e) => Err(e),
    }
}

/// The renderer requests trust; only a positive answer in the system dialog grants it.
pub async fn confirm<R: Runtime>(app: &AppHandle<R>, roots: &[Directory]) -> Result<(), String> {
    // The global fs:scope denies the editor this directory, including its partial file.
    let dir = app
        .path()
        .app_data_dir()
        .map_err(|e| e.to_string())?
        .join("mcp-directory-trust");
    authorize(&dir, roots, async |path| {
        let (send, answer) = tokio::sync::oneshot::channel();
        app.dialog()
            .message(format!("Allow MCP clients to open and save documents without asking in this folder and its subfolders?\n\n{path:?}"))
            .title("Trust MCP directory?")
            .buttons(MessageDialogButtons::YesNo)
            .show(move |allowed| { let _ = send.send(allowed); });
        answer.await == Ok(true)
    }).await
}

async fn authorize<F: std::future::Future<Output = bool> + Send>(
    dir: &Path,
    roots: &[Directory],
    confirm_path: impl Fn(PathBuf) -> F,
) -> Result<(), String> {
    let file = dir.join("policy.json");
    if !roots.iter().any(|r| r.trusted) {
        return match std::fs::remove_file(file) {
            Ok(()) => Ok(()),
            Err(e) if e.kind() == ErrorKind::NotFound => Ok(()),
            Err(e) => Err(e.to_string()),
        };
    }
    let policy = serde_json::to_vec(roots).map_err(|e| e.to_string())?;
    if approved_policy(&file, &policy).map_err(|e| e.to_string())? {
        return Ok(());
    }
    for root in roots.iter().filter(|r| r.trusted) {
        if !confirm_path(root.path.clone()).await {
            return Err("The MCP directory was not trusted.".into());
        }
    }
    std::fs::create_dir_all(dir).map_err(|e| e.to_string())?;
    let partial = dir.join("policy.partial");
    std::fs::write(&partial, policy)
        .and_then(|()| std::fs::rename(partial, file))
        .map_err(|e| e.to_string())
}

#[derive(PartialEq, Eq, Debug)]
pub enum Consent {
    Allow,
    Ask,
    Deny,
}

pub fn consent(roots: &[Directory], tool: &str, path: &Path) -> Consent {
    if !super::mcp::editor_opens(tool) {
        return Consent::Ask;
    }
    // Only opening needs the file to exist; the other document tools may write a new one.
    let Some(target) = document_path(path, tool != "open_document") else {
        return Consent::Deny;
    };
    let mut decision = Consent::Deny;
    for root in roots {
        if target.starts_with(&root.path) {
            if target == root.path {
                return Consent::Deny;
            }
            if !root.trusted {
                return Consent::Ask;
            }
            decision = Consent::Allow;
        }
    }
    decision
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

    #[test]
    fn approves_only_document_tools_in_exclusively_trusted_roots() {
        let temp = tempfile::tempdir().unwrap();
        let base = temp.path().canonicalize().unwrap();
        let folder = base.join("work");
        let nested = folder.join("private");
        fs::create_dir_all(&nested).unwrap();
        let file = folder.join("open.fig");
        fs::write(&file, b"design").unwrap();
        let mut roots = [directory(&folder, true), directory(&nested, false)];
        assert_eq!(consent(&roots, "open_document", &file), Consent::Allow);
        assert_eq!(consent(&roots, "export_image", &file), Consent::Ask);
        let missing = folder.join("new/design.fig");
        for tool in ["save_document", "create_document", "close_document"] {
            assert_eq!(consent(&roots, tool, &file), Consent::Allow);
            assert_eq!(consent(&roots, tool, &missing), Consent::Allow);
        }
        assert_eq!(consent(&roots, "open_document", &missing), Consent::Deny);
        for path in [
            base.join("work-extra/new.fig"),
            folder.join("../outside.fig"),
            folder.clone(),
        ] {
            assert_eq!(consent(&roots, "save_document", &path), Consent::Deny);
        }
        let private = nested.join("new.fig");
        for _ in 0..2 {
            assert_eq!(consent(&roots, "save_document", &private), Consent::Ask);
            roots.reverse();
        }
        roots[0].trusted = false;
        roots[1].trusted = true;
        assert_eq!(consent(&roots, "save_document", &private), Consent::Ask);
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
                consent(&roots, "save_document", &root.join(path)),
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
        assert!(authorize(&store, &roots, async |_| false).await.is_err());
        assert!(!store.exists());
        authorize(&store, &roots, |path| {
            std::future::ready(path == parent.path)
        })
        .await
        .unwrap();
        authorize(&store, &roots, async |_| {
            panic!("unchanged policy asked again")
        })
        .await
        .unwrap();
        assert!(authorize(&store, &[parent], async |_| false).await.is_err());
        authorize(&store, &[subset], async |_| {
            panic!("untrusted folder asked")
        })
        .await
        .unwrap();
        assert!(authorize(&store, &roots, async |_| false).await.is_err());
    }
}
