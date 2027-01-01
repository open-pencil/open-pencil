//! Which child of a record each swap and assignment goes to: the one holding the layer its path
//! names next, or, where none does, the slot frames whose content may hold it (`routeToChildren`
//! in `packages/fig/src/instance-overrides/interpret.ts`).

use super::{Expansion, Structural};
use crate::index::{GuidMap, NO_GUID, RecordId};

/// The slot frames one layer was sent to, shared by them: once none holds what it names, it is
/// unresolved.
pub(super) struct SlotSearch {
    /// Slot frames that have not looked for it yet.
    open: usize,
    found: bool,
}

/// What a record's static descendants hold for a path segment.
enum Held {
    Nowhere,
    Once {
        /// The child that is the match or holds it.
        top: RecordId,
        /// Whether that child is the match itself.
        direct: bool,
    },
    Repeatedly,
}

type Routed = GuidMap<RecordId, Vec<Structural>>;

impl Expansion<'_> {
    /// Sends each layer to the direct child whose static subtree holds its first segment.
    pub(super) fn route(&mut self, parent: RecordId, layers: Vec<Structural>) -> Routed {
        let mut routed = Routed::default();
        for layer in layers {
            let segment = self.index.guids[layer.path.start as usize];
            match self.find_static(parent, segment) {
                Held::Once { top, direct } => {
                    if let Some(search) = layer.search {
                        // Content of a second slot holding it makes the path as ambiguous as two
                        // matches in one.
                        if core::mem::replace(&mut self.slot_searches[search].found, true) {
                            self.unresolved.structural += 1;
                            continue;
                        }
                    }
                    let path = if direct {
                        layer.path.tail()
                    } else {
                        layer.path
                    };
                    routed.entry(top).or_default().push(Structural {
                        path,
                        search: None,
                        ..layer
                    });
                }
                Held::Nowhere => self.search_slots(parent, layer, &mut routed),
                Held::Repeatedly => self.unresolved.structural += 1,
            }
        }
        routed
    }

    /// Sends a layer to every slot frame that might hold what it names: slot content is known only
    /// once the frame showing it expands. A frame finding nothing leaves it to the others.
    fn search_slots(&mut self, parent: RecordId, layer: Structural, routed: &mut Routed) {
        let index = self.index;
        let children = index.children(parent).iter().copied();
        let slots: Vec<RecordId> = children.filter(|&child| self.holds_slot(child)).collect();
        let search = layer.search.unwrap_or_else(|| {
            self.slot_searches.push(SlotSearch {
                open: 1,
                found: false,
            });
            self.slot_searches.len() - 1
        });
        let state = &mut self.slot_searches[search];
        state.open = state.open + slots.len() - 1;
        if state.open == 0 && !state.found {
            self.unresolved.structural += 1;
        }
        for slot in slots {
            routed.entry(slot).or_default().push(Structural {
                search: Some(search),
                ..layer
            });
        }
    }

    /// Whether a record is a slot frame, or holds one outside any instance.
    fn holds_slot(&self, record: RecordId) -> bool {
        let index = self.index;
        let mut stack = vec![record];
        while let Some(node) = stack.pop() {
            let record = &index.records[node];
            let mut references = index.references[record.references.range()].iter();
            if references.any(|reference| reference.field == index.ids.field_slot) {
                return true;
            }
            if record.component == NO_GUID {
                stack.extend(index.children(node));
            }
        }
        false
    }

    /// Finds a path segment among a record's static descendants, through ordinary containers but
    /// never into an instance.
    fn find_static(&self, parent: RecordId, guid: u64) -> Held {
        let index = self.index;
        let mut held = Held::Nowhere;
        let children = index.children(parent).iter();
        let mut stack: Vec<(RecordId, RecordId)> = children.map(|&top| (top, top)).collect();
        while let Some((node, top)) = stack.pop() {
            if self.matches(node, guid) {
                if !matches!(held, Held::Nowhere) {
                    return Held::Repeatedly;
                }
                held = Held::Once {
                    top,
                    direct: node == top,
                };
            } else if index.records[node].component == NO_GUID {
                stack.extend(index.children(node).iter().map(|&child| (child, top)));
            }
        }
        held
    }
}
