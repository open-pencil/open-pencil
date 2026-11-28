//! Tauri commands that list system fonts and return their data to the canvas renderer.

mod catalog;
#[cfg(target_os = "macos")]
mod macos;
mod names;
mod sfnt;
mod style;
pub mod watch;

use serde::Serialize;

/// A family and its faces, each by the name its font gives it, with its weight and slant.
#[derive(Serialize, Clone)]
pub struct FontFamily {
    family: String,
    faces: Vec<catalog::ListedFace>,
}

fn enumerate_system_fonts() -> Vec<FontFamily> {
    let mut families: Vec<FontFamily> = catalog::families()
        .into_iter()
        .filter(|(_, faces)| !faces.is_empty())
        .map(|(family, faces)| FontFamily { family, faces })
        .collect();
    families.sort_by(|a, b| a.family.cmp(&b.family));
    families
}

/// The installed families, read once until the fonts change (`watch`).
#[tauri::command]
pub async fn list_system_fonts() -> Vec<FontFamily> {
    tauri::async_runtime::spawn_blocking(enumerate_system_fonts)
        .await
        .unwrap_or_default()
}

#[derive(Debug, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct FontLoadError {
    code: FontLoadErrorCode,
    message: String,
}

#[derive(Clone, Copy, Debug, PartialEq, Serialize)]
#[serde(rename_all = "kebab-case")]
enum FontLoadErrorCode {
    NotFound,
    Failed,
}

impl FontLoadError {
    fn new(code: FontLoadErrorCode, message: String) -> Self {
        Self { code, message }
    }
}

/// A face the frontend may choose for a family: its handle, its place in its file, which the
/// frontend stands alone at (`standaloneFace`), and whether its outlines draw.
#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
pub struct ListedFace {
    handle: catalog::FaceHandle,
    index: u32,
    drawable: bool,
}

/// The faces listed for a family, and whether macOS lists the family only in outlines the
/// renderer cannot draw, which the catalog leaves out (PingFang on macOS 15 and later).
#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
pub struct FamilyFaces {
    faces: Vec<ListedFace>,
    unsupported: bool,
}

fn family_faces_blocking(family: String, elsewhere: bool) -> FamilyFaces {
    let faces: Vec<ListedFace> = catalog::family_faces(&family, elsewhere)
        .into_iter()
        .map(|(handle, face)| ListedFace {
            drawable: sfnt::has_drawable_outlines(face.data.as_ref(), face.index),
            index: face.index,
            handle,
        })
        .collect();
    #[cfg(target_os = "macos")]
    let unsupported = faces.is_empty() && macos::family_has_only_unsupported_outlines(&family);
    #[cfg(not(target_os = "macos"))]
    let unsupported = false;
    FamilyFaces { faces, unsupported }
}

/// The faces the platform lists under `family`, and with `elsewhere` also those listed under
/// another family whose font names it, for the frontend to choose among (`chooseInstalledFace`).
#[tauri::command]
pub async fn family_faces(family: String, elsewhere: bool) -> FamilyFaces {
    tauri::async_runtime::spawn_blocking(move || family_faces_blocking(family, elsewhere))
        .await
        .unwrap_or(FamilyFaces {
            faces: Vec::new(),
            unsupported: false,
        })
}

fn not_found(handle: &catalog::FaceHandle) -> FontLoadError {
    FontLoadError::new(
        FontLoadErrorCode::NotFound,
        format!("Font face is no longer installed: {handle:?}"),
    )
}

async fn blocking_font_read(
    read: impl FnOnce() -> Result<Vec<u8>, FontLoadError> + Send + 'static,
) -> Result<tauri::ipc::Response, FontLoadError> {
    let data = tauri::async_runtime::spawn_blocking(read)
        .await
        .map_err(|e| {
            FontLoadError::new(
                FontLoadErrorCode::Failed,
                format!("Font load task failed: {e}"),
            )
        })??;
    Ok(tauri::ipc::Response::new(data))
}

/// The tables a listed face is described from (`describeInstalledFace`), as a font of only those.
#[tauri::command]
pub async fn face_description(
    handle: catalog::FaceHandle,
) -> Result<tauri::ipc::Response, FontLoadError> {
    blocking_font_read(move || {
        let face = catalog::load_handle(&handle).ok_or_else(|| not_found(&handle))?;
        sfnt::description_tables(face.data.as_ref(), face.index).ok_or_else(|| {
            FontLoadError::new(
                FontLoadErrorCode::Failed,
                format!("Font data is malformed: {handle:?}"),
            )
        })
    })
    .await
}

/// The data of the font file that holds a listed face; the frontend stands a collection's face
/// alone (`standaloneFace`).
#[tauri::command]
pub async fn load_face(handle: catalog::FaceHandle) -> Result<tauri::ipc::Response, FontLoadError> {
    blocking_font_read(move || {
        let face = catalog::load_handle(&handle).ok_or_else(|| not_found(&handle))?;
        Ok(face.data.as_ref().to_vec())
    })
    .await
}
