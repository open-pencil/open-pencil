//! The byte blobs a document's records name by index: outlines and vector networks. A layer keeps
//! the index, so a glyph or an outline many layers share stays one piece of the file.

use open_pencil_fig::Document;
use serde::Deserialize;

/// Every blob of a document, borrowed from its message.
#[derive(Debug, Clone, Default)]
pub struct Blobs<'a>(Vec<&'a [u8]>);

#[derive(Deserialize, Default)]
#[serde(default)]
struct Message<'a> {
    #[serde(borrow)]
    blobs: Vec<Blob<'a>>,
}

#[derive(Deserialize, Default)]
#[serde(default)]
struct Blob<'a> {
    #[serde(borrow)]
    bytes: &'a [u8],
}

impl<'a> Blobs<'a> {
    pub fn read(document: &'a Document) -> open_pencil_fig::Result<Self> {
        let definition = document
            .schema
            .definition("Message")
            .ok_or(open_pencil_fig::Error::Message)?;
        let message: Message<'a> =
            open_pencil_fig::kiwi::from_message(&document.schema, &document.message, 0, definition)
                .map_err(|_| open_pencil_fig::Error::Message)?;
        Ok(Self(
            message.blobs.into_iter().map(|blob| blob.bytes).collect(),
        ))
    }

    pub fn get(&self, index: u32) -> Option<&'a [u8]> {
        self.0.get(index as usize).copied()
    }
}

impl<'a> FromIterator<&'a [u8]> for Blobs<'a> {
    fn from_iter<T: IntoIterator<Item = &'a [u8]>>(blobs: T) -> Self {
        Self(blobs.into_iter().collect())
    }
}
