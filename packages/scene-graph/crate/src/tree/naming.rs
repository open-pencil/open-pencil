//! The ids layers take as they are added (`packages/scene-graph/src/instances/layer-ids.ts`).

use open_pencil_fig::index::{RecordId, guid_string};
use open_pencil_fig::model::GUID;

use super::{Layer, LayerId, Source, Tree};
use crate::variables::Id;

/// The separator between the steps of a copy's id.
pub(super) const SEPARATOR: char = ';';

impl Tree<'_> {
    /// A layer that is a record of its own: under its GUID, or a counter id where a layer has
    /// that already.
    pub(super) fn push_record(
        &mut self,
        record: RecordId,
        parent: Option<LayerId>,
        source: Source,
    ) -> LayerId {
        if self.of_record.contains_key(&record) {
            let id = self.counter_id();
            return self.push_layer(id, parent, None, source);
        }
        let id = guid_string(self.document.index.records[record].guid);
        let layer = self.push_layer(id, parent, None, source);
        self.of_record.insert(record, layer);
        layer
    }

    /// The copy of the component layer `copied` that the instance `scope` shows (`copyLayerId`).
    pub(super) fn push_copy(
        &mut self,
        scope: LayerId,
        copied: LayerId,
        parent: Option<LayerId>,
        source: Source,
    ) -> LayerId {
        let owner = self[scope].owner.unwrap_or(scope);
        let mut id = if owner == scope {
            format!("I{}", self[scope].id)
        } else {
            self[scope].id.clone()
        };
        self.push_segments(copied, &mut id);
        self.push_layer(id, parent, Some(owner), source)
    }

    /// The outermost instance a copy is in, and the steps to the copy from there.
    pub(super) fn address(&self, copy: LayerId) -> Option<(LayerId, &str)> {
        let owner = self[copy].owner?;
        // A copy's id is its owner's after a prefix, then a separator and the steps.
        Some((owner, &self[copy].id[self[owner].id.len() + 2..]))
    }

    /// Adds the steps that address a component's layer from an instance of it: the instances it
    /// sits inside, outermost first, then its own id (`layerSegments`).
    pub(super) fn push_segments(&self, layer: LayerId, id: &mut String) {
        if let Some(owner) = self[layer].owner {
            self.push_segments(owner, id);
            // A copy's id is its owner's, after the prefix, then the steps below it.
            id.push_str(&self[layer].id[1 + self[owner].id.len()..]);
            return;
        }
        let mut above = self[layer].parent;
        while let Some(holder) = above {
            let record = self.record_of(self[holder].source);
            if self.is_instance(record) {
                self.push_segments(holder, id);
                break;
            }
            if self.is_symbol(record) {
                break;
            }
            above = self[holder].parent;
        }
        id.push(SEPARATOR);
        id.push_str(&self[layer].id);
    }

    pub(super) fn push_layer(
        &mut self,
        id: Id,
        parent: Option<LayerId>,
        owner: Option<LayerId>,
        source: Source,
    ) -> LayerId {
        self.layers.push(Layer {
            id,
            parent,
            children: Vec::new(),
            component: None,
            owner,
            source,
        });
        LayerId(self.layers.len() - 1)
    }

    /// The next counter id no record of the file has, on a page read or not.
    pub(super) fn counter_id(&mut self) -> Id {
        loop {
            let guid = GUID {
                session_id: 0,
                local_id: self.next_id,
            };
            self.next_id += 1;
            if self.document.index.find_guid(&guid).is_none() {
                return guid_string(guid.packed());
            }
        }
    }
}
