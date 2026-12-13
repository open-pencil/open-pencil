//! The font files the platform lists, through fontique, and reads of their bytes. The frontend
//! reads each file's faces, names, and traits with Core (`readInstalledFaces`), as the CLI reads
//! the files in its font folders, so every host picks a face by the same code.

use fontique::{Collection, CollectionOptions, FontInfo, GenericFamily, SourceKind};
use std::collections::{BTreeMap, HashSet};
use std::fs::File;
use std::io::{Read, Seek, SeekFrom};
use std::path::{Path, PathBuf};
use std::sync::{Mutex, OnceLock};

struct Catalog {
    collection: Collection,
    /// The files listed since the collection was made, the only ones the frontend may read.
    listed: HashSet<PathBuf>,
}

static CATALOG: OnceLock<Mutex<Catalog>> = OnceLock::new();

fn system_collection() -> Collection {
    Collection::new(CollectionOptions {
        shared: false,
        system_fonts: true,
    })
}

fn with_catalog<T>(f: impl FnOnce(&mut Catalog) -> T) -> T {
    let catalog = CATALOG.get_or_init(|| {
        Mutex::new(Catalog {
            collection: system_collection(),
            listed: HashSet::new(),
        })
    });
    let mut catalog = catalog
        .lock()
        .unwrap_or_else(std::sync::PoisonError::into_inner);
    f(&mut catalog)
}

/// A font file and its length in bytes.
#[derive(Clone, Debug, PartialEq, Eq, serde::Serialize)]
pub struct FontFile {
    pub path: String,
    pub size: u64,
}

fn font_path(font: &FontInfo) -> Option<PathBuf> {
    match &font.source().kind {
        SourceKind::Path(path) => Some(path.to_path_buf()),
        SourceKind::Memory(_) => None,
    }
}

/// The files of `paths` that exist, once each, by path, recorded as listed so they may be read.
fn list(catalog: &mut Catalog, paths: impl IntoIterator<Item = PathBuf>) -> Vec<FontFile> {
    let mut files = BTreeMap::new();
    for path in paths {
        if files.contains_key(&path) {
            continue;
        }
        if let Ok(metadata) = std::fs::metadata(&path) {
            files.insert(path, metadata.len());
        }
    }
    files
        .into_iter()
        .map(|(path, size)| {
            let file = FontFile {
                path: path.to_string_lossy().into_owned(),
                size,
            };
            catalog.listed.insert(path);
            file
        })
        .collect()
}

/// Every font file the platform lists, under any family.
pub fn font_files() -> Vec<FontFile> {
    with_catalog(|catalog| {
        let names: Vec<String> = catalog
            .collection
            .family_names()
            .map(String::from)
            .collect();
        let paths: Vec<PathBuf> = names
            .iter()
            .filter_map(|name| catalog.collection.family_by_name(name))
            .flat_map(|family| {
                family
                    .fonts()
                    .iter()
                    .filter_map(font_path)
                    .collect::<Vec<_>>()
            })
            .collect();
        list(catalog, paths)
    })
}

/// The font files the platform lists under `family`, and `extra` besides, such as the files
/// macOS lists for a family in outlines fontique leaves out.
pub fn family_files(family: &str, extra: impl IntoIterator<Item = PathBuf>) -> Vec<FontFile> {
    with_catalog(|catalog| {
        let mut paths: Vec<PathBuf> = catalog
            .collection
            .family_by_name(family)
            .map(|family| family.fonts().iter().filter_map(font_path).collect())
            .unwrap_or_default();
        paths.extend(extra);
        list(catalog, paths)
    })
}

/// The first family the platform draws `generic` in, by fontique's name for it; none when the
/// platform names no family for it, as macOS does for the `ui-` generics.
pub fn generic_family(generic: GenericFamily) -> Option<String> {
    with_catalog(|catalog| {
        let id = catalog.collection.generic_families(generic).next()?;
        catalog.collection.family_name(id).map(String::from)
    })
}

/// Lists the system fonts again, as installed now; the files listed before may not be read.
pub fn rescan() {
    with_catalog(|catalog| {
        catalog.collection = system_collection();
        catalog.listed.clear();
    });
}

/// Why a read of a font file failed.
#[derive(Debug, PartialEq)]
pub enum ReadError {
    /// The file was not listed since the fonts were last listed.
    NotListed,
    Failed(String),
}

/// The bytes of each `(position, length)` range of a listed file, one after another. A range
/// that runs past the end of the file fails the read.
pub fn read_ranges(path: &Path, ranges: &[(u64, u32)]) -> Result<Vec<u8>, ReadError> {
    if !with_catalog(|catalog| catalog.listed.contains(path)) {
        return Err(ReadError::NotListed);
    }
    read_file_ranges(path, ranges)
}

fn read_file_ranges(path: &Path, ranges: &[(u64, u32)]) -> Result<Vec<u8>, ReadError> {
    let failed = |error: std::io::Error| ReadError::Failed(format!("{}: {error}", path.display()));
    let mut file = File::open(path).map_err(failed)?;
    let total: usize = ranges.iter().map(|(_, length)| *length as usize).sum();
    let mut bytes = Vec::with_capacity(total);
    for &(position, length) in ranges {
        let start = bytes.len();
        bytes.resize(start + length as usize, 0);
        file.seek(SeekFrom::Start(position)).map_err(failed)?;
        file.read_exact(&mut bytes[start..]).map_err(failed)?;
    }
    Ok(bytes)
}

#[cfg(test)]
mod tests {
    use super::*;
    use std::io::Write;

    fn temp_font(name: &str, bytes: &[u8]) -> PathBuf {
        let path =
            std::env::temp_dir().join(format!("open-pencil-{}-{name}.ttf", std::process::id()));
        File::create(&path).unwrap().write_all(bytes).unwrap();
        path
    }

    #[test]
    fn reads_ranges_one_after_another() {
        let path = temp_font("ranges", b"0123456789");
        assert_eq!(
            read_file_ranges(&path, &[(2, 3), (8, 2), (0, 1)]).unwrap(),
            b"234890"
        );
        std::fs::remove_file(path).unwrap();
    }

    #[test]
    fn fails_a_range_past_the_end() {
        let path = temp_font("short", b"01234");
        assert!(matches!(
            read_file_ranges(&path, &[(3, 4)]),
            Err(ReadError::Failed(_))
        ));
        std::fs::remove_file(path).unwrap();
    }

    #[test]
    fn reads_only_listed_files() {
        let path = temp_font("listed", b"012345");
        assert_eq!(read_ranges(&path, &[(0, 1)]), Err(ReadError::NotListed));
        let files = with_catalog(|catalog| list(catalog, [path.clone(), path.clone()]));
        assert_eq!(files.len(), 1);
        assert_eq!(files[0].size, 6);
        assert_eq!(read_ranges(&path, &[(1, 2)]).unwrap(), b"12");
        std::fs::remove_file(path).unwrap();
    }
}
