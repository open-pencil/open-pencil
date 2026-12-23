//! The order of a container's layers, as loads add to it (`packages/fig/src/document/saved-order.ts`).

use std::collections::{HashMap, HashSet};

use super::{LayerId, Source, Tree};

/// How a load places a layer among those its container held before.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub(super) enum Order {
    /// By the order the file lists the container's records in.
    Rank,
    /// By saved position alone: ahead of a held layer saved at the same one, and last without one.
    Position,
}

impl Tree<'_> {
    /// Lists a container's layers, then those it is drawn with. Those held before keep the order
    /// they had, and one a load adds takes its saved place among them (`mergeSavedOrder`).
    pub(super) fn order_children(&mut self, container: LayerId, order: Order) {
        let index = &self.document.index;
        let children = core::mem::take(&mut self.layers[container.0].children);
        let (generated, held): (Vec<_>, Vec<_>) = children
            .into_iter()
            .partition(|&child| matches!(self[child].source, Source::Generated(..)));
        let is_held: HashSet<LayerId> = held.iter().copied().collect();
        let saved = index.children(self.record_of(self[container].source));
        let rank: HashMap<LayerId, usize> = saved
            .iter()
            .filter_map(|record| self.of_record.get(record).copied())
            .filter(|&child| self[child].parent == Some(container))
            .enumerate()
            .map(|(rank, child)| (child, rank))
            .collect();
        let mut added: Vec<LayerId> = rank.keys().copied().collect();
        added.retain(|child| !is_held.contains(child));
        added.sort_unstable_by_key(|child| rank[child]);
        let position = |layer: LayerId| {
            let record = self.record_of(self[layer].source);
            &self.document.message[index.records[record].position.range()]
        };
        let goes_before = |added: LayerId, held: LayerId| match order {
            Order::Rank => rank[&added] < rank.get(&held).copied().unwrap_or_default(),
            Order::Position => !position(added).is_empty() && position(added) <= position(held),
        };
        let mut added = added.into_iter().peekable();
        let mut children = Vec::with_capacity(rank.len() + generated.len());
        for held in held {
            while let Some(added) = added.next_if(|&added| goes_before(added, held)) {
                children.push(added);
            }
            children.push(held);
        }
        children.extend(added);
        children.extend(generated);
        self.layers[container.0].children = children;
    }
}
