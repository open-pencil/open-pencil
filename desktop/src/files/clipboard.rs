//! Images the person copied in Finder, Explorer, or a Linux file manager, for Paste.
//!
//! A file copy puts references on the system clipboard, not bytes, and the webview does not see
//! them, so the editor asks here for the image files the clipboard lists and reads each one while
//! the clipboard still lists it.

use std::path::{Path, PathBuf};

use tauri::{Runtime, Webview};

use super::grants::from_editor;

/// The extensions Paste places as pictures or SVG layers.
const IMAGE_EXTENSIONS: [&str; 7] = ["png", "jpg", "jpeg", "gif", "webp", "avif", "svg"];

fn is_image(path: &Path) -> bool {
    path.extension()
        .and_then(|extension| extension.to_str())
        .is_some_and(|extension| {
            IMAGE_EXTENSIONS
                .iter()
                .any(|known| known.eq_ignore_ascii_case(extension))
        })
}

/// The files on the system clipboard, none when it holds no file copy; an error when the
/// clipboard cannot be read, such as while another app holds it.
fn copied_files() -> Result<Vec<PathBuf>, String> {
    listed(arboard::Clipboard::new().and_then(|mut clipboard| clipboard.get().file_list()))
}

/// A clipboard without files is an empty list, any other failure an error.
fn listed(read: Result<Vec<PathBuf>, arboard::Error>) -> Result<Vec<PathBuf>, String> {
    match read {
        Ok(files) => Ok(files),
        Err(arboard::Error::ContentNotAvailable) => Ok(Vec::new()),
        Err(error) => Err(error.to_string()),
    }
}

/// The image files among the clipboard's files, in their order.
fn images(listed: Vec<PathBuf>) -> Vec<PathBuf> {
    listed
        .into_iter()
        .filter(|path| is_image(path) && path.is_file())
        .collect()
}

/// The bytes of `path` when it is an image file the clipboard lists.
fn read_listed(path: &Path, listed: &[PathBuf]) -> Option<Vec<u8>> {
    if !is_image(path) || !listed.iter().any(|copied| copied == path) {
        return None;
    }
    std::fs::read(path).ok()
}

/// The image files the person copied, for Paste to read with `read_clipboard_image_file`.
#[tauri::command]
pub async fn clipboard_image_files<R: Runtime>(
    webview: Webview<R>,
) -> Result<Vec<PathBuf>, String> {
    from_editor(webview.label())?;
    tauri::async_runtime::spawn_blocking(|| copied_files().map(images))
        .await
        .map_err(|error| error.to_string())?
}

/// The bytes of an image file the clipboard lists now; any other path is refused.
#[tauri::command]
pub async fn read_clipboard_image_file<R: Runtime>(
    webview: Webview<R>,
    path: PathBuf,
) -> Result<tauri::ipc::Response, String> {
    from_editor(webview.label())?;
    let listed = tauri::async_runtime::spawn_blocking(copied_files)
        .await
        .map_err(|error| error.to_string())??;
    tauri::async_runtime::spawn_blocking(move || read_listed(&path, &listed))
        .await
        .map_err(|error| error.to_string())?
        .map(tauri::ipc::Response::new)
        .ok_or_else(|| "The clipboard lists no such image file.".to_owned())
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn knows_images_by_extension_in_any_case() {
        assert!(is_image(Path::new("/tmp/photo.jpg")));
        assert!(is_image(Path::new("/tmp/Photo.JPEG")));
        assert!(is_image(Path::new("/tmp/logo.Svg")));
        assert!(!is_image(Path::new("/tmp/notes.txt")));
        assert!(!is_image(Path::new("/tmp/design.fig")));
        assert!(!is_image(Path::new("/tmp/png")));
    }

    #[test]
    fn reads_a_clipboard_without_files_as_none_and_fails_on_access_errors() {
        let file = PathBuf::from("/tmp/photo.png");
        assert_eq!(listed(Ok(vec![file.clone()])), Ok(vec![file]));
        assert_eq!(
            listed(Err(arboard::Error::ContentNotAvailable)),
            Ok(Vec::new())
        );
        assert!(listed(Err(arboard::Error::ClipboardOccupied)).is_err());
    }

    #[test]
    fn lists_only_image_files_in_order() {
        let folder = tempfile::tempdir().unwrap();
        let second = folder.path().join("b.png");
        let first = folder.path().join("a.jpg");
        let text = folder.path().join("c.txt");
        let named_like_an_image = folder.path().join("folder.png");
        std::fs::write(&second, b"png").unwrap();
        std::fs::write(&first, b"jpg").unwrap();
        std::fs::write(&text, b"text").unwrap();
        std::fs::create_dir(&named_like_an_image).unwrap();

        let listed = images(vec![
            second.clone(),
            text,
            named_like_an_image,
            first.clone(),
            folder.path().join("gone.png"),
        ]);

        assert_eq!(listed, vec![second, first]);
    }

    #[test]
    fn reads_only_listed_images() {
        let folder = tempfile::tempdir().unwrap();
        let image = folder.path().join("photo.png");
        let other = folder.path().join("other.png");
        let text = folder.path().join("notes.txt");
        std::fs::write(&image, b"image").unwrap();
        std::fs::write(&other, b"other").unwrap();
        std::fs::write(&text, b"text").unwrap();
        let listed = vec![image.clone(), text.clone()];

        assert_eq!(read_listed(&image, &listed), Some(b"image".to_vec()));
        assert_eq!(read_listed(&other, &listed), None);
        assert_eq!(read_listed(&text, &listed), None);
        let gone = folder.path().join("gone.png");
        assert_eq!(read_listed(&gone, std::slice::from_ref(&gone)), None);
    }
}
