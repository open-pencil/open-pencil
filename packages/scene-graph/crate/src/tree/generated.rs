//! The layers a sticky, shape with text, or connector is drawn with, which no record holds
//! (`packages/fig/src/node-change/generated/`).

use open_pencil_fig::index::RecordId;

use super::{LayerId, Source, Tree};

impl Tree<'_> {
    /// Makes the layers a record's object is drawn with, such as a sticky's text.
    pub(super) fn push_generated(&mut self, record: RecordId, layer: LayerId) {
        let ty = self.document.index.records[record].ty;
        for &generated in self.types.generated(ty) {
            let id = self.counter_id();
            let source = Source::Generated(record, generated);
            let generated = self.push_layer(id, Some(layer), None, source);
            self.layers[layer.0].children.push(generated);
        }
    }

    /// The layers a layer is drawn with, which follow those its record holds.
    pub(super) fn generated(&self, layer: LayerId) -> Vec<LayerId> {
        let children = self[layer].children.iter().copied();
        children
            .filter(|&child| matches!(self[child].source, Source::Generated(..)))
            .collect()
    }

    /// Copies the layers the component layer `copied` is drawn with into its copy.
    pub(super) fn copy_generated(&mut self, scope: LayerId, copied: LayerId, copy: LayerId) {
        for generated in self.generated(copied) {
            let source = self[generated].source;
            let generated = self.push_copy(scope, generated, Some(copy), source);
            self.layers[copy.0].children.push(generated);
        }
    }
}
