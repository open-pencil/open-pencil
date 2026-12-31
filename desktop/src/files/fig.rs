use std::{borrow::Cow, io::Write};

use serde_with::SerializeDisplay;
use tauri::ipc::{InvokeBody, Request, Response};

/// The zstd level Figma itself saves with.
const DEFAULT_COMPRESSION_LEVEL: i32 = 3;
const DEFAULT_FIG_KIWI_VERSION: u32 = 101;

/// Why a save's document data could not be compressed.
#[derive(Debug, thiserror::Error, SerializeDisplay)]
pub enum CompressError {
    #[error("compress_fig_canvas needs a raw request body or a JSON byte array")]
    InvalidBody,
    #[error("invalid byte in compress_fig_canvas request body")]
    InvalidByte,
    #[error("missing x-fig-schema-length")]
    NoSchemaLength,
    #[error("invalid x-fig-schema-length")]
    InvalidSchemaLength,
    #[error("x-fig-schema-length is past the request body")]
    SchemaPastBody,
    #[error("missing or unknown x-fig-kind")]
    UnknownKind,
    #[error("a canvas chunk exceeds 4 GiB")]
    ChunkTooLarge,
    #[error(transparent)]
    Zstd(#[from] std::io::Error),
    #[error(transparent)]
    Task(#[from] tauri::Error),
}

/// Compresses a save's document data into its `canvas.fig` entry on a blocking thread, since high
/// zstd levels take seconds. `schemaDeflated` followed by `kiwiData` arrive as one byte payload,
/// and `x-fig-schema-length` says where the first ends. The images stay in the webview,
/// which writes the archive around the result, so they never cross IPC.
#[tauri::command]
pub async fn compress_fig_canvas(request: Request<'_>) -> Result<Response, CompressError> {
    let body = compression_body(request.body())?;
    let headers = request.headers();
    let header = |name: &str| headers.get(name).and_then(|value| value.to_str().ok());
    let (schema, _) = split_body(&body, header("x-fig-schema-length"))?;
    let schema_len = schema.len();
    let version = header("x-fig-version")
        .and_then(|value| value.parse::<u32>().ok())
        .unwrap_or(DEFAULT_FIG_KIWI_VERSION);
    let compression_level =
        header("x-fig-compression-level").and_then(|value| value.parse::<i32>().ok());
    let kind_header = canvas_header(header("x-fig-kind"))?;
    let body = body.into_owned();

    tauri::async_runtime::spawn_blocking(move || {
        let (schema_deflated, kiwi_data) = body.split_at(schema_len);
        write_fig_canvas(
            schema_deflated,
            kiwi_data,
            version,
            compression_level,
            kind_header,
        )
    })
    .await?
    .map(Response::new)
}

/// Tauri's postMessage fallback delivers the same bytes as a JSON number array.
fn compression_body(body: &InvokeBody) -> Result<Cow<'_, [u8]>, CompressError> {
    match body {
        InvokeBody::Raw(data) => Ok(Cow::Borrowed(data)),
        InvokeBody::Json(serde_json::Value::Array(data)) => data
            .iter()
            .map(|value| {
                value
                    .as_u64()
                    .and_then(|byte| u8::try_from(byte).ok())
                    .ok_or(CompressError::InvalidByte)
            })
            .collect::<Result<Vec<u8>, _>>()
            .map(Cow::Owned),
        _ => Err(CompressError::InvalidBody),
    }
}

/// The deflated schema and the Kiwi data a request body holds, split where its
/// `x-fig-schema-length` says the schema ends.
fn split_body<'b>(
    body: &'b [u8],
    schema_length: Option<&str>,
) -> Result<(&'b [u8], &'b [u8]), CompressError> {
    let at: usize = schema_length
        .ok_or(CompressError::NoSchemaLength)?
        .parse()
        .map_err(|_| CompressError::InvalidSchemaLength)?;
    body.split_at_checked(at)
        .ok_or(CompressError::SchemaPastBody)
}

/// The header a canvas of this kind starts with; a `.fig`, `.jam` and `.deck` differ only in it.
fn canvas_header(kind: Option<&str>) -> Result<&'static [u8; 8], CompressError> {
    match kind {
        Some("design") => Ok(b"fig-kiwi"),
        Some("board") => Ok(b"fig-jam."),
        Some("slides") => Ok(b"fig-deck"),
        _ => Err(CompressError::UnknownKind),
    }
}

/// The `fig-kiwi` container Figma reads as a document's data.
fn write_fig_canvas(
    schema_deflated: &[u8],
    kiwi_data: &[u8],
    version: u32,
    compression_level: Option<i32>,
    kind_header: &'static [u8; 8],
) -> Result<Vec<u8>, CompressError> {
    let levels = zstd::compression_level_range();
    let level = compression_level
        .unwrap_or(DEFAULT_COMPRESSION_LEVEL)
        .clamp(*levels.start(), *levels.end());
    // Figma rejects zstd frames that do not declare their decompressed size.
    let mut encoder = zstd::Encoder::new(Vec::new(), level)?;
    encoder.include_contentsize(true)?;
    encoder.set_pledged_src_size(Some(kiwi_data.len() as u64))?;
    encoder.write_all(kiwi_data)?;
    let zstd_data = encoder.finish()?;

    let fig_kiwi_len = 8 + 4 + 4 + schema_deflated.len() + 4 + zstd_data.len();
    let mut fig_kiwi = Vec::with_capacity(fig_kiwi_len);
    fig_kiwi.extend_from_slice(kind_header);
    fig_kiwi.extend_from_slice(&version.to_le_bytes());
    fig_kiwi.extend_from_slice(&chunk_length(schema_deflated)?.to_le_bytes());
    fig_kiwi.extend_from_slice(schema_deflated);
    fig_kiwi.extend_from_slice(&chunk_length(&zstd_data)?.to_le_bytes());
    fig_kiwi.extend_from_slice(&zstd_data);
    Ok(fig_kiwi)
}

/// A chunk's length as the container's `u32` field holds it.
fn chunk_length(chunk: &[u8]) -> Result<u32, CompressError> {
    u32::try_from(chunk.len()).map_err(|_| CompressError::ChunkTooLarge)
}

#[cfg(test)]
mod tests {
    use super::{canvas_header, compression_body, split_body, write_fig_canvas, CompressError};
    use serde_json::json;
    use tauri::ipc::InvokeBody;

    #[test]
    fn compresses_the_same_canvas_from_raw_and_post_message_bodies() {
        let data = vec![0, 255, 1, 128, 8, 9];
        let raw = InvokeBody::Raw(data.clone());
        let json = InvokeBody::Json(json!(data));
        let compress = |body: &InvokeBody| {
            let bytes = compression_body(body).unwrap();
            let (schema, kiwi) = split_body(&bytes, Some("2")).unwrap();
            write_fig_canvas(schema, kiwi, 101, None, b"fig-kiwi").unwrap()
        };
        assert_eq!(compression_body(&json).unwrap().as_ref(), data);
        assert_eq!(compress(&raw), compress(&json));
    }

    #[test]
    fn rejects_non_byte_json_bodies() {
        for invalid in [
            json!([-1]),
            json!([256]),
            json!([1.5]),
            json!(["1"]),
            json!([null]),
        ] {
            assert!(matches!(
                compression_body(&InvokeBody::Json(invalid)),
                Err(CompressError::InvalidByte)
            ));
        }
        assert!(matches!(
            compression_body(&InvokeBody::Json(json!({"bytes": [0]}))),
            Err(CompressError::InvalidBody)
        ));
    }

    #[test]
    fn splits_the_body_where_the_schema_ends() {
        let body = [1, 2, 3, 4];
        assert_eq!(
            split_body(&body, Some("1")).unwrap(),
            (&body[..1], &body[1..])
        );
        // A schema may fill the body, leaving no Kiwi data, or be empty.
        assert_eq!(split_body(&body, Some("4")).unwrap(), (&body[..], &[][..]));
        assert_eq!(split_body(&body, Some("0")).unwrap(), (&[][..], &body[..]));
        assert!(matches!(
            split_body(&body, Some("5")),
            Err(CompressError::SchemaPastBody)
        ));
        assert!(matches!(
            split_body(&body, Some("four")),
            Err(CompressError::InvalidSchemaLength)
        ));
        assert!(matches!(
            split_body(&body, None),
            Err(CompressError::NoSchemaLength)
        ));
    }

    #[test]
    fn names_the_document_kind_in_its_header() {
        for (kind, expected) in [
            ("design", b"fig-kiwi"),
            ("board", b"fig-jam."),
            ("slides", b"fig-deck"),
        ] {
            let header = canvas_header(Some(kind)).unwrap();
            let canvas = write_fig_canvas(&[], &[1, 2, 3], 101, Some(3), header).unwrap();
            assert_eq!(&canvas[..8], expected);
        }
        assert!(canvas_header(Some("spreadsheet")).is_err());
        assert!(canvas_header(None).is_err());
    }

    #[test]
    fn lays_out_the_version_and_both_chunks_by_their_lengths() {
        let schema = [9, 8, 7, 6];
        let data = b"kiwi message";
        let canvas = write_fig_canvas(&schema, data, 101, None, b"fig-kiwi").unwrap();
        let word = |at: usize| u32::from_le_bytes(canvas[at..at + 4].try_into().unwrap());
        assert_eq!(word(8), 101);
        assert_eq!(word(12), 4);
        assert_eq!(&canvas[16..20], &schema);
        let frame = &canvas[24..];
        assert_eq!(word(20) as usize, frame.len());
        assert_eq!(zstd::decode_all(frame).unwrap(), data);
    }
}
