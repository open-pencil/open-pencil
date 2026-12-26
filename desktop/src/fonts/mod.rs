//! Tauri commands that list the system's font files and read their bytes. The frontend reads
//! the faces in them with Core, as every host does (`src/app/editor/fonts/system.ts`).

mod catalog;
mod generic;
#[cfg(target_os = "macos")]
mod macos;
pub mod watch;

use std::path::PathBuf;

use serde::Serialize;

pub use catalog::FontFile;

#[derive(Debug, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct FontReadError {
    code: FontReadErrorCode,
    message: String,
}

#[derive(Clone, Copy, Debug, PartialEq, Serialize)]
#[serde(rename_all = "kebab-case")]
enum FontReadErrorCode {
    NotListed,
    Failed,
}

async fn blocking<T: Send + 'static>(run: impl FnOnce() -> T + Send + 'static, fallback: T) -> T {
    tauri::async_runtime::spawn_blocking(run)
        .await
        .unwrap_or(fallback)
}

/// Every font file the platform lists, read once per call; the frontend keeps what it reads
/// until the fonts change (`watch`).
#[tauri::command]
pub async fn font_files() -> Vec<FontFile> {
    blocking(catalog::font_files, Vec::new()).await
}

/// The font files the platform lists under `family`. Where fontique lists none, macOS may still
/// list the family in outlines the renderer cannot draw (PingFang's `hvgl` on macOS 15 and
/// later), which fontique leaves out; those files are listed, so the frontend reports such a
/// family rather than a missing one.
#[tauri::command]
pub async fn family_font_files(family: String) -> Vec<FontFile> {
    blocking(
        move || {
            let files = catalog::family_files(&family, []);
            #[cfg(target_os = "macos")]
            if files.is_empty() {
                return catalog::family_files(&family, macos::family_font_paths(&family));
            }
            files
        },
        Vec::new(),
    )
    .await
}

/// The family the platform draws the CSS generic family `name` in, as Blitz picks it, such as
/// Helvetica for `sans-serif` on macOS; none for a family's own name, and for a generic the
/// platform names no family for.
#[tauri::command]
pub async fn css_generic_family(name: String) -> Option<String> {
    blocking(
        move || {
            let generic = generic::css_generic(&name)?;
            catalog::generic_family(generic).map(generic::document_family)
        },
        None,
    )
    .await
}

/// The bytes of each `(position, length)` range of a listed font file, one after another.
#[tauri::command]
pub async fn read_font_file(
    path: String,
    ranges: Vec<(u64, u32)>,
) -> Result<tauri::ipc::Response, FontReadError> {
    let path = PathBuf::from(path);
    let read = tauri::async_runtime::spawn_blocking(move || catalog::read_ranges(&path, &ranges))
        .await
        .map_err(|error| FontReadError {
            code: FontReadErrorCode::Failed,
            message: format!("Font read task failed: {error}"),
        })?;
    match read {
        Ok(bytes) => Ok(tauri::ipc::Response::new(bytes)),
        Err(catalog::ReadError::NotListed) => Err(FontReadError {
            code: FontReadErrorCode::NotListed,
            message: "The file is not a font file the system lists".into(),
        }),
        Err(catalog::ReadError::Failed(message)) => Err(FontReadError {
            code: FontReadErrorCode::Failed,
            message,
        }),
    }
}
