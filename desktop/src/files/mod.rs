//! Documents on disk: `.fig` export, the files the editor was given, the recent files list, and
//! images copied in a file manager.

pub mod clipboard;
pub mod fig;
pub mod grants;
pub mod recent;

/// The pictures and SVG the canvas places, by extension: what Paste reads from a file copy, and
/// the images a document may name beside itself.
const IMAGE_EXTENSIONS: [&str; 7] = ["png", "jpg", "jpeg", "gif", "webp", "avif", "svg"];

/// Whether `extension` names a picture or SVG the canvas places, in any case.
fn is_image_extension(extension: &str) -> bool {
    IMAGE_EXTENSIONS
        .iter()
        .any(|known| known.eq_ignore_ascii_case(extension))
}
