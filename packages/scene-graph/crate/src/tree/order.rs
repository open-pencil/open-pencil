//! The order of a container's layers, as loads add to it (`saved-order.ts` and
//! `load-transaction.ts` in `packages/fig/src/document/`).

use std::collections::{HashMap, HashSet};

use super::{LayerId, Source, Tree};

/// How a load places a layer among those its container held before.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub(super) enum Order {
    /// By the order the file lists the container's records in.
    Rank,
    /// By saved position: after the held layer saved nearest before it, or ahead of the first one
    /// when none is.
    Position,
}

impl Tree<'_> {
    /// Lists a container's layers, then those it is drawn with. Those held before keep the order
    /// they had, and one a load adds takes its saved place among them.
    pub(super) fn order_children(&mut self, container: LayerId, order: Order) {
        let index = &self.document.index;
        let children = core::mem::take(&mut self.layers[container.0].children);
        let (generated, held): (Vec<_>, Vec<_>) = children
            .into_iter()
            .partition(|&child| matches!(self[child].source, Source::Generated(..)));
        let saved: Vec<LayerId> = index
            .children(self.record_of(self[container].source))
            .iter()
            .filter_map(|record| self.of_record.get(record).copied())
            .filter(|&child| self[child].parent == Some(container))
            .collect();
        let mut children = if held.is_empty() {
            saved
        } else {
            match order {
                Order::Rank => by_rank(&held, &saved),
                Order::Position => self.by_position(&held, &saved),
            }
        };
        children.extend(generated);
        self.layers[container.0].children = children;
    }

    /// `mergeSavedOrder` in `saved-order.ts`. Every record a
    /// container lists has a position, so none is left without a place.
    fn by_position(&self, held: &[LayerId], saved: &[LayerId]) -> Vec<LayerId> {
        let position = |layer: LayerId| {
            let record = self.record_of(self[layer].source);
            &self.document.message[self.document.index.records[record].position.range()]
        };
        let mut anchors: Vec<LayerId> = held.to_vec();
        anchors.sort_by_key(|&layer| position(layer));
        let mut before: Vec<LayerId> = Vec::new();
        let mut after: HashMap<LayerId, Vec<LayerId>> = HashMap::new();
        for added in added(held, saved) {
            let below = anchors.partition_point(|&anchor| position(anchor) < position(added));
            if below == 0 {
                before.push(added);
            } else {
                after.entry(anchors[below - 1]).or_default().push(added);
            }
        }
        let mut merged = Vec::new();
        for &layer in held {
            if anchors.first() == Some(&layer) {
                merged.append(&mut before);
            }
            merged.push(layer);
            merged.extend(after.remove(&layer).into_iter().flatten());
        }
        merged
    }
}

/// The saved layers not held before, in saved order.
fn added(held: &[LayerId], saved: &[LayerId]) -> impl Iterator<Item = LayerId> {
    let held: HashSet<LayerId> = held.iter().copied().collect();
    saved
        .iter()
        .copied()
        .filter(move |layer| !held.contains(layer))
}

/// `mergeSavedOrder` in `load-transaction.ts`: each before the first held layer listed after it.
fn by_rank(held: &[LayerId], saved: &[LayerId]) -> Vec<LayerId> {
    let rank: HashMap<LayerId, usize> = saved.iter().copied().zip(0..).collect();
    let mut added = added(held, saved).peekable();
    let mut merged = Vec::with_capacity(saved.len());
    for layer in held {
        while let Some(added) =
            added.next_if(|added| rank.get(layer).is_some_and(|held| rank[added] < *held))
        {
            merged.push(added);
        }
        merged.push(*layer);
    }
    merged.extend(added);
    merged
}
