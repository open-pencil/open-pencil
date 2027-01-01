//! A document's pages as a host pairs them with its own.

use std::error::Error;

use open_pencil_fig::index::guid_string;
use open_pencil_fig::{Document, Properties};
use serde::Serialize;
use typed_index_collections::TiVec;

use super::pieces::Pieces;
use crate::bindings::bound_values;
use crate::convert::{Layer, bind_page, layer, occurrence_layer};
use crate::variables::{Id, Variables};

#[derive(Serialize)]
pub(super) struct Pages<L> {
    pages: Vec<Page<L>>,
}

#[derive(Serialize)]
pub(super) struct Page<L> {
    pub(super) id: Id,
    pub(super) layers: L,
}

/// The id of the page at `page` in the document's list.
pub(super) fn page_id(document: &Document, page: usize) -> Id {
    guid_string(document.index.records[document.index.pages[page]].guid)
}

/// Every page with what `layers` gives for its occurrences, in tree order.
pub(super) fn pages<L>(
    document: &Document,
    layers: impl Fn(&Properties<'_>) -> open_pencil_fig::Result<Vec<L>>,
) -> open_pencil_fig::Result<Pages<Vec<L>>> {
    let records = document.records();
    let mut pages = Vec::new();
    for page in 0..document.index.pages.len() {
        let Some(expansion) = document.expand_page(page) else {
            continue;
        };
        pages.push(Page {
            id: page_id(document, page),
            layers: layers(&records.properties(&expansion)?)?,
        });
    }
    Ok(Pages { pages })
}

/// Every layer of every page as its record alone makes it, the page first, before any variable
/// gives it a value; `None` for a record that makes no layer.
pub(super) fn layers(document: &Document) -> Result<Pages<Vec<Option<Layer>>>, Box<dyn Error>> {
    let blobs = document.blobs()?;
    let read = pages(document, |properties| {
        let occurrences = properties.expansion().occurrences.keys();
        occurrences
            .map(|occurrence| Ok(layer(&*properties.of(occurrence)?, &blobs)))
            .collect()
    })?;
    Ok(read)
}

/// Every layer of every page as `layers` gives it, showing the values its bindings give it.
pub(super) fn bound_layers(
    document: &Document,
) -> Result<Pages<Vec<Option<Layer>>>, Box<dyn Error>> {
    let blobs = document.blobs()?;
    let (variables, _) = Variables::read(document)?;
    let read = pages(document, |properties| {
        let expansion = properties.expansion();
        let bound = bound_values(properties, &variables, &blobs)?;
        let occurrences = expansion.occurrences.keys();
        let layers = occurrences.map(|occurrence| occurrence_layer(properties, occurrence, &blobs));
        let mut layers = layers.collect::<open_pencil_fig::Result<TiVec<_, _>>>()?;
        bind_page(expansion, &mut layers, &bound);
        Ok(layers.into())
    })?;
    Ok(read)
}

/// The layers of each page that `bound_layers` gives, packed, without the records that make none.
pub(super) fn pack(document: &Document) -> Result<Vec<u8>, Box<dyn Error>> {
    let mut pieces = Pieces::default();
    for page in bound_layers(document)?.pages {
        pieces.add(page.layers.iter().flatten())?;
    }
    Ok(pieces.bytes)
}
