//! The canvas a `.fig` file holds: a zip archive with a `canvas.fig` entry, or a bare canvas as
//! older files are. A canvas is an 8-byte header naming what it is for, a version, and
//! length-prefixed chunks: the Kiwi schema, deflated, then the message, Zstandard or deflated.
//! Follows `parseFigBuffer` in `packages/fig/src/archive/index.ts`.

use crate::Error;

/// What a canvas is for, by its header.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum Kind {
    Design,
    Board,
    Slides,
}

impl Kind {
    fn of(bytes: &[u8]) -> Option<Self> {
        match bytes.get(..8)? {
            b"fig-kiwi" => Some(Self::Design),
            b"fig-jam." => Some(Self::Board),
            b"fig-deck" => Some(Self::Slides),
            _ => None,
        }
    }
}

/// A canvas with its chunks decompressed.
pub struct Canvas {
    pub kind: Kind,
    pub version: u32,
    /// The binary Kiwi schema.
    pub schema: Vec<u8>,
    /// The Kiwi message: every record of the document.
    pub message: Vec<u8>,
}

/// Opens a `.fig` file, zipped or bare.
pub fn read_canvas(file: &[u8]) -> Result<Canvas, Error> {
    if Kind::of(file).is_some() {
        return parse_canvas(file);
    }
    parse_canvas(&canvas_entry(file)?)
}

fn parse_canvas(bytes: &[u8]) -> Result<Canvas, Error> {
    let kind = Kind::of(bytes).ok_or(Error::NotFig)?;
    let word = |at: usize| -> Result<u32, Error> {
        let bytes = bytes.get(at..at + 4).ok_or(Error::Truncated)?;
        Ok(u32::from_le_bytes([bytes[0], bytes[1], bytes[2], bytes[3]]))
    };
    let version = word(8)?;
    let mut chunks = Vec::new();
    let mut at = 12;
    while at < bytes.len() {
        let length = word(at)? as usize;
        at += 4;
        let end = at.checked_add(length).filter(|&end| end <= bytes.len());
        chunks.push(&bytes[at..end.ok_or(Error::Truncated)?]);
        at += length;
    }
    // A recognized header with fewer than two chunks ends before its message; any that follow, as a
    // bare canvas's thumbnail does, are only checked to be whole.
    let [schema, message, ..] = chunks[..] else {
        return Err(Error::Truncated);
    };
    Ok(Canvas {
        kind,
        version,
        schema: inflate(schema)?,
        message: decompress(message)?,
    })
}

const ZSTD_MAGIC: [u8; 4] = [0x28, 0xb5, 0x2f, 0xfd];

/// The most a chunk may decompress to: the index addresses the message with 32-bit offsets, and
/// a damaged or hostile chunk must not grow its output until allocation fails.
const MAX_DECOMPRESSED: usize = u32::MAX as usize;

fn decompress(chunk: &[u8]) -> Result<Vec<u8>, Error> {
    if !chunk.starts_with(&ZSTD_MAGIC) {
        return inflate(chunk);
    }
    decode_within(chunk, MAX_DECOMPRESSED)
}

/// Every Zstandard frame in the chunk, in order, up to `limit` bytes in all.
fn decode_within(chunk: &[u8], limit: usize) -> Result<Vec<u8>, Error> {
    zrip_decode::decompress_with_limit(chunk, limit).map_err(|error| match error {
        zrip_core::DecompressError::OutputTooSmall => Error::TooLarge,
        _ => Error::Decompress,
    })
}

/// Raw deflate, without a zlib header.
fn inflate(chunk: &[u8]) -> Result<Vec<u8>, Error> {
    inflate_within(chunk, MAX_DECOMPRESSED)
}

fn inflate_within(chunk: &[u8], limit: usize) -> Result<Vec<u8>, Error> {
    use miniz_oxide::inflate::TINFLStatus;
    miniz_oxide::inflate::decompress_to_vec_with_limit(chunk, limit).map_err(|error| {
        if error.status == TINFLStatus::HasMoreOutput {
            Error::TooLarge
        } else {
            Error::Decompress
        }
    })
}

/// The archive entry that holds the canvas: `canvas.fig`, or `canvas` in older files, or else the
/// largest entry that is not an image or JSON.
fn canvas_entry(file: &[u8]) -> Result<Vec<u8>, Error> {
    let archive = rawzip::ZipArchive::from_slice(file).map_err(|_| Error::NotFig)?;
    let mut entries = Vec::new();
    for entry in archive.entries() {
        let entry = entry.map_err(|_| Error::Archive)?;
        let name = entry.file_path().as_bytes().to_vec();
        entries.push(Entry {
            name,
            size: entry.uncompressed_size_hint(),
            method: entry.compression_method(),
            wayfinder: entry.wayfinder(),
        });
    }
    let named = |wanted: &[u8]| entries.iter().find(|entry| entry.name == wanted);
    let chosen = named(b"canvas.fig")
        .or_else(|| named(b"canvas"))
        .or_else(|| {
            let mut largest: Option<&Entry> = None;
            for entry in entries.iter().filter(|entry| !is_likely_asset(&entry.name)) {
                if largest.is_none_or(|largest| largest.size < entry.size) {
                    largest = Some(entry);
                }
            }
            largest
        });
    let chosen = chosen.ok_or(Error::NoCanvas)?;
    let data = archive
        .get_entry(chosen.wayfinder)
        .map_err(|_| Error::Archive)?
        .data();
    match chosen.method {
        rawzip::CompressionMethod::STORE => Ok(data.to_vec()),
        rawzip::CompressionMethod::DEFLATE => {
            // The directory's size bounds what the entry may inflate to.
            let limit = usize::try_from(chosen.size).map_err(|_| Error::TooLarge)?;
            inflate_within(data, limit)
        }
        _ => Err(Error::Archive),
    }
}

struct Entry {
    name: Vec<u8>,
    size: u64,
    method: rawzip::CompressionMethod,
    wayfinder: rawzip::ZipArchiveEntryWayfinder,
}

fn is_likely_asset(name: &[u8]) -> bool {
    let lower = name.to_ascii_lowercase();
    [b".png".as_slice(), b".jpg", b".json"]
        .iter()
        .any(|suffix| lower.ends_with(suffix))
}

#[cfg(test)]
mod tests {
    use super::*;

    fn frame(byte: u8, length: usize) -> Vec<u8> {
        zrip_encode::compress(&vec![byte; length], 1).unwrap()
    }

    #[test]
    fn refuses_a_canvas_cut_short_after_its_message() {
        let mut canvas = b"fig-kiwi\x65\0\0\0".to_vec();
        let schema = miniz_oxide::deflate::compress_to_vec(b"schema", 1);
        for chunk in [schema, frame(b'a', 6), b"thumbnail".to_vec()] {
            canvas.extend(u32::try_from(chunk.len()).unwrap().to_le_bytes());
            canvas.extend(chunk);
        }
        assert_eq!(parse_canvas(&canvas).unwrap().message, b"aaaaaa");
        // Cut inside its third chunk, and inside that chunk's length.
        for cut in [1, 11] {
            let short = &canvas[..canvas.len() - cut];
            assert_eq!(parse_canvas(short).err(), Some(Error::Truncated));
        }
    }

    #[test]
    fn decodes_every_frame_of_a_chunk_in_order() {
        let chunk = [frame(b'a', 600), frame(b'b', 600)].concat();
        let message = decode_within(&chunk, 1200).unwrap();
        assert_eq!(message, [vec![b'a'; 600], vec![b'b'; 600]].concat());
    }

    #[test]
    fn refuses_frames_that_decode_past_the_limit() {
        assert_eq!(
            decode_within(&frame(b'a', 1201), 1200),
            Err(Error::TooLarge)
        );
        let chunk = [frame(b'a', 600), frame(b'b', 601)].concat();
        assert_eq!(decode_within(&chunk, 1200), Err(Error::TooLarge));
    }

    #[test]
    fn refuses_a_damaged_frame() {
        let mut chunk = frame(b'a', 600);
        chunk.truncate(chunk.len() - 4);
        assert_eq!(decode_within(&chunk, 1200), Err(Error::Decompress));
    }
}
