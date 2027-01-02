//! The record each layer is converted from, with its instance layers combined.

use std::rc::Rc;

use open_pencil_fig::index::RecordId;
use open_pencil_fig::model::NodeChange;
use open_pencil_fig::{Properties, Result};

use super::links::links;
use super::overrides::overrides;
use super::source::sources;
use super::{Details, LayerId, Source, Tree};
use crate::variables::Variables;

/// The records a tree's layers are converted from, each combined when first asked for and then
/// kept, so every step that reads the layers shares them.
pub struct LayerRecords<'t> {
    tree: &'t Tree<'t>,
    /// By the tree's parts.
    parts: Vec<Properties<'t>>,
}

impl<'t> LayerRecords<'t> {
    /// The field values of a loaded page's occurrences, by the page's record.
    pub fn page(&self, page: RecordId) -> Option<&Properties<'t>> {
        self.parts.get(*self.tree.page_parts.get(&page)?)
    }

    /// What the document says about every layer beside its own fields, given its variables.
    pub fn details(&self, variables: &Variables) -> Result<Details> {
        let links = links(self.tree, self)?;
        let overrides = overrides(self.tree, self, &links)?;
        let sources = sources(self.tree, self, &links, &overrides, variables)?;
        Ok(Details {
            links,
            overrides,
            sources,
        })
    }

    /// The field values of every expansion the tree's layers come from: its loaded pages, and the
    /// components they use from elsewhere.
    pub fn parts(&self) -> &[Properties<'t>] {
        &self.parts
    }
}

impl Tree<'_> {
    /// The records the layers are converted from.
    pub fn records(&self) -> Result<LayerRecords<'_>> {
        let parts = self.parts.iter();
        let parts = parts.map(|part| self.records.properties(&part.expansion));
        Ok(LayerRecords {
            tree: self,
            parts: parts.collect::<Result<_>>()?,
        })
    }

    /// Visits every layer that has a record, with the record's fields as the layer holds them. The
    /// layers another layer is drawn with have none.
    pub(super) fn each_record(
        &self,
        records: &LayerRecords<'_>,
        mut visit: impl FnMut(LayerId, &Rc<NodeChange>),
    ) -> Result<()> {
        for (part, (expanded, fields)) in self.parts.iter().zip(&records.parts).enumerate() {
            for (at, layer) in expanded.layers.iter_enumerated() {
                let Some(layer) = *layer else { continue };
                // A layer two expansions place is converted from the one that made it.
                if let Source::Placed(place) = self[layer].source
                    && place.part == part
                    && place.occurrence == at
                {
                    visit(layer, &fields.of(place.occurrence)?);
                }
            }
        }
        for layer in self.ids() {
            if let Source::Record(record) = self[layer].source
                && let Some(record) = self.records.completed(record)?
            {
                visit(layer, &record);
            }
        }
        Ok(())
    }
}
