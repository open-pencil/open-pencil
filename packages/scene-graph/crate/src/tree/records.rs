//! The record each layer is converted from, with its instance layers combined.

use std::rc::Rc;

use open_pencil_fig::model::NodeChange;

use super::{LayerId, Source, Tree};

impl Tree<'_> {
    /// Visits every layer that has a record, with the record's fields as the layer holds them. The
    /// layers another layer is drawn with have none.
    pub(super) fn each_record(
        &self,
        mut visit: impl FnMut(LayerId, &Rc<NodeChange>),
    ) -> open_pencil_fig::Result<()> {
        for (part, expanded) in self.parts.iter().enumerate() {
            let properties = self.document.properties(&expanded.expansion)?;
            for (at, layer) in expanded.layers.iter().enumerate() {
                let Some(layer) = *layer else { continue };
                // A layer two expansions place is converted from the one that made it.
                if let Source::Placed(place) = self[layer].source
                    && place.part == part
                    && usize::from(place.occurrence) == at
                {
                    visit(layer, &properties.of(place.occurrence)?);
                }
            }
        }
        let nothing = self.document.expand_nothing();
        let records = self.document.properties(&nothing)?;
        for layer in self.ids() {
            if let Source::Record(record) = self[layer].source
                && let Some(record) = records.completed(record)?
            {
                visit(layer, &record);
            }
        }
        Ok(())
    }
}
