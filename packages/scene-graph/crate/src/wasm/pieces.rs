//! A stream of packed layers in one result: each piece after its length, both padded to the 8
//! bytes a piece is read from.

use serde::Serialize;

use crate::packed::{Error, Packer};

const ALIGNMENT: usize = 8;

#[derive(Default)]
pub(super) struct Pieces {
    packer: Packer,
    pub(super) bytes: Vec<u8>,
}

impl Pieces {
    /// Adds a piece with these rows.
    pub(super) fn add(
        &mut self,
        rows: impl IntoIterator<Item = impl Serialize>,
    ) -> Result<(), Error> {
        for row in rows {
            self.packer.row(&row)?;
        }
        let piece = self.packer.take()?;
        self.bytes.extend((piece.len() as u64).to_le_bytes());
        self.bytes.extend(piece);
        let padded = self.bytes.len().next_multiple_of(ALIGNMENT);
        self.bytes.resize(padded, 0);
        Ok(())
    }
}
