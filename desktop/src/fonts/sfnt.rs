//! Byte-level knowledge of OpenType font files, independent of how fonts are discovered.

use read_fonts::types::Tag;
use read_fonts::FontRef;
use std::io::{Read, Seek, SeekFrom};

const TTC_TAG: &[u8; 4] = b"ttcf";
const OUTLINE_TABLES: [&[u8; 4]; 3] = [b"glyf", b"CFF ", b"CFF2"];
const OFFSET_TABLE_SIZE: usize = 12;
const TABLE_RECORD_SIZE: usize = 16;

fn read_array<const N: usize>(reader: &mut impl Read) -> Option<[u8; N]> {
    let mut bytes = [0; N];
    reader.read_exact(&mut bytes).ok()?;
    Some(bytes)
}

/// The tables the frontend describes a face from (`FACE_DESCRIPTION_TABLES` in Core): its names,
/// weight, width, slant, and variation axes.
const DESCRIPTION_TABLES: [&[u8; 4]; 4] = [b"name", b"OS/2", b"head", b"fvar"];

/// A font of only face `index`'s description tables, each starting on a four-byte boundary, so
/// the frontend reads the face's names and traits as it reads any font's, without its outlines.
pub fn description_tables(data: &[u8], index: u32) -> Option<Vec<u8>> {
    let face = FontRef::from_index(data, index).ok()?;
    let tables: Vec<(&[u8; 4], &[u8])> = DESCRIPTION_TABLES
        .iter()
        .filter_map(|tag| Some((*tag, face.table_data(Tag::new(tag))?.as_bytes())))
        .collect();
    let mut font = Vec::new();
    font.extend(0x0001_0000u32.to_be_bytes());
    font.extend((tables.len() as u16).to_be_bytes());
    font.extend([0; 6]);
    let mut at = OFFSET_TABLE_SIZE + tables.len() * TABLE_RECORD_SIZE;
    for (tag, bytes) in &tables {
        font.extend(*tag);
        font.extend([0; 4]);
        font.extend(u32::try_from(at).ok()?.to_be_bytes());
        font.extend(u32::try_from(bytes.len()).ok()?.to_be_bytes());
        at += bytes.len().div_ceil(4) * 4;
    }
    for (_, bytes) in &tables {
        font.extend(*bytes);
        font.resize(font.len().div_ceil(4) * 4, 0);
    }
    Some(font)
}

/// Whether face `index` stores outlines in a table the renderer draws.
pub fn has_drawable_outlines(data: &[u8], index: u32) -> bool {
    FontRef::from_index(data, index).is_ok_and(|face| {
        OUTLINE_TABLES
            .iter()
            .any(|tag| face.table_data(Tag::new(tag)).is_some())
    })
}

/// Returns whether every face in a font file stores outlines only in a table the renderer cannot
/// draw, such as Apple's `hvgl` (PingFang on macOS 15 and later). Reads only the table directories
/// from the stream, as it runs on every failed load of such a family: read-fonts would need the
/// whole file, tens of megabytes for PingFang, in memory.
pub fn has_only_unsupported_outlines(reader: &mut (impl Read + Seek)) -> Option<bool> {
    let header: [u8; 12] = read_array(reader)?;
    let face_offsets = if &header[0..4] == TTC_TAG {
        let count = u32::from_be_bytes(header[8..12].try_into().ok()?);
        (0..count)
            .map(|_| read_array::<4>(reader).map(|offset| u32::from_be_bytes(offset) as u64))
            .collect::<Option<Vec<_>>>()?
    } else {
        vec![0]
    };
    for offset in face_offsets {
        reader.seek(SeekFrom::Start(offset + 4)).ok()?;
        let num_tables = u16::from_be_bytes(read_array(reader)?);
        reader.seek(SeekFrom::Current(6)).ok()?;
        let mut tags = Vec::with_capacity(num_tables as usize);
        for _ in 0..num_tables {
            let record: [u8; 16] = read_array(reader)?;
            tags.push([record[0], record[1], record[2], record[3]]);
        }
        let drawable = tags.iter().any(|tag| OUTLINE_TABLES.contains(&tag));
        if drawable || !tags.contains(b"hvgl") {
            return Some(false);
        }
    }
    Some(true)
}

#[cfg(test)]
mod tests {
    use super::*;
    use std::io::Cursor;

    fn face(tags: &[&[u8; 4]]) -> Vec<u8> {
        let mut data = 0x0001_0000u32.to_be_bytes().to_vec();
        data.extend((tags.len() as u16).to_be_bytes());
        data.extend([0; 6]);
        for tag in tags {
            data.extend(*tag);
            data.extend([0; 12]);
        }
        data
    }

    fn collection(faces: &[Vec<u8>]) -> Vec<u8> {
        let mut data = TTC_TAG.to_vec();
        data.extend(0x0001_0000u32.to_be_bytes());
        data.extend((faces.len() as u32).to_be_bytes());
        let mut offset = 12 + faces.len() * 4;
        for face in faces {
            data.extend((offset as u32).to_be_bytes());
            offset += face.len();
        }
        faces.iter().for_each(|face| data.extend(face));
        data
    }

    fn check(data: Vec<u8>) -> Option<bool> {
        has_only_unsupported_outlines(&mut Cursor::new(data))
    }

    #[test]
    fn detects_collections_with_only_hvgl_outlines() {
        let hvgl = face(&[b"cmap", b"fvar", b"hvgl", b"name"]);
        assert_eq!(check(collection(&[hvgl.clone(), hvgl])), Some(true));
    }

    #[test]
    fn accepts_fonts_with_drawable_outlines() {
        assert_eq!(check(face(&[b"cmap", b"glyf", b"loca"])), Some(false));
        assert_eq!(check(face(&[b"CFF ", b"cmap"])), Some(false));
        let mixed = collection(&[face(&[b"hvgl"]), face(&[b"CFF2"])]);
        assert_eq!(check(mixed), Some(false));
    }

    #[test]
    fn ignores_truncated_data() {
        assert_eq!(check(vec![0; 6]), None);
        let mut truncated = face(&[b"hvgl", b"cmap"]);
        truncated.truncate(20);
        assert_eq!(check(truncated), None);
    }

    #[test]
    fn keeps_only_a_face_s_description_tables() {
        let inter = include_bytes!("../../../packages/core/assets/Inter-SemiBold.ttf");
        let font = description_tables(inter, 0).unwrap();
        let described = FontRef::new(&font).unwrap();
        let tags: Vec<_> = described
            .table_directory()
            .table_records()
            .iter()
            .map(|record| record.tag())
            .collect();
        assert_eq!(
            tags,
            [Tag::new(b"name"), Tag::new(b"OS/2"), Tag::new(b"head")]
        );
        let original = FontRef::new(inter).unwrap();
        assert_eq!(
            described.table_data(Tag::new(b"name")).unwrap().as_bytes(),
            original.table_data(Tag::new(b"name")).unwrap().as_bytes()
        );
        assert_eq!(description_tables(b"not a font", 0), None);
    }

    #[test]
    fn tells_drawable_faces_from_hvgl_ones() {
        let inter = include_bytes!("../../../packages/core/assets/Inter-SemiBold.ttf");
        assert!(has_drawable_outlines(inter, 0));
        assert!(!has_drawable_outlines(&face(&[b"cmap", b"hvgl"]), 0));
        assert!(!has_drawable_outlines(b"not a font", 0));
    }
}
