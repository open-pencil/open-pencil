//! The byte blobs a document's records name by index: outlines and vector networks.

use serde::Deserialize;

/// Every blob of a document, borrowed from its message.
#[derive(Debug, Clone, Default)]
pub struct Blobs<'a>(Vec<&'a [u8]>);

/// The message's blobs; its other fields are skipped in the bytes.
#[derive(Deserialize, Default)]
#[serde(default)]
pub(crate) struct Message<'a> {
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
    pub fn get(&self, index: u32) -> Option<&'a [u8]> {
        self.0.get(index as usize).copied()
    }
}

impl<'a> From<Message<'a>> for Blobs<'a> {
    fn from(message: Message<'a>) -> Self {
        message.blobs.into_iter().map(|blob| blob.bytes).collect()
    }
}

impl<'a> FromIterator<&'a [u8]> for Blobs<'a> {
    fn from_iter<T: IntoIterator<Item = &'a [u8]>>(blobs: T) -> Self {
        Self(blobs.into_iter().collect())
    }
}
