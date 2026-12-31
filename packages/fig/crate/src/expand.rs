//! A page's instances expanded into occurrences, following
//! `packages/fig/src/instance-overrides/interpret.ts`: an instance expands its component's
//! subtree, swaps and property assignments are routed down to the instance they configure before
//! it expands, and property layers and saved derived data are placed onto the built subtree
//! afterwards. An occurrence refers to its source record and is never a copy of it: what owners
//! do to it is kept as steps, each naming the entry whose fields it applies, which stay in the
//! message until [`crate::properties`] reads them.

#![expect(
    clippy::cast_possible_truncation,
    reason = "positions and counts within a message, which `Index::build` keeps under 4 GiB"
)]

mod routing;

use std::collections::{BTreeMap, HashMap};
use std::ops::Range;

use typed_index_collections::TiVec;

use crate::index::{Definition, GuidSet, Index, NO_GUID, NONE, RecordFlags, RecordId, Run, Value};
use crate::kiwi::Span;
use routing::SlotSearch;

/// How deeply layers may nest, counting each instance's component as a level. Figma's documents
/// nest tens of levels; expanding goes one call deeper for each, so the bound keeps a damaged or
/// crafted file from exhausting the stack.
pub const MAX_DEPTH: u32 = 256;

/// An occurrence's position in its expansion's occurrences.
#[derive(Debug, Clone, Copy, PartialEq, Eq, Hash, PartialOrd, Ord)]
#[repr(transparent)]
pub struct OccurrenceId(pub u32);

impl OccurrenceId {
    /// No occurrence.
    pub const NONE: Self = Self(u32::MAX);

    /// The occurrence, where it is one.
    pub fn some(self) -> Option<Self> {
        (self != Self::NONE).then_some(self)
    }
}

impl From<usize> for OccurrenceId {
    fn from(at: usize) -> Self {
        Self(at as u32)
    }
}

impl From<OccurrenceId> for usize {
    fn from(id: OccurrenceId) -> Self {
        id.0 as Self
    }
}

bitflags::bitflags! {
    /// What an occurrence is.
    #[derive(Debug, Clone, Copy, PartialEq, Eq, Hash, Default)]
    #[repr(transparent)]
    pub struct OccurrenceFlags: u32 {
        /// The occurrence expanded a component.
        const INSTANCE = 1;
        /// The occurrence's component is missing or would contain itself, so it has no children.
        const DANGLING = 2;
        /// The occurrence placed slot content.
        const SLOT = 4;
        /// A swap replaced the component the instance record names.
        const SWAPPED = 8;
    }
}

/// One layer of the expanded page.
#[derive(Debug, Clone, Copy)]
#[repr(C)]
pub struct Occurrence {
    /// The record it places.
    pub record: RecordId,
    pub parent: OccurrenceId,
    pub first_child: OccurrenceId,
    pub last_child: OccurrenceId,
    pub next_sibling: OccurrenceId,
    pub flags: OccurrenceFlags,
    /// The component record it expanded, or `RecordId::NONE`.
    pub component: RecordId,
    /// The component definition whose layers it shows, or `RecordId::NONE`: `component`, or where
    /// that is an instance standing in as a component, the definition at the end of the chain.
    pub main: RecordId,
    /// The GUID of the component it expands once bindings and swaps chose it, also where the
    /// file lacks that component, or `NO_GUID`.
    pub expands: u64,
    /// One past the last occurrence below it.
    pub end: OccurrenceId,
}

impl Occurrence {
    /// Whether it shows a component's layers.
    pub fn shows_component(&self) -> bool {
        self.main != RecordId::NONE
    }
}

/// The entry whose fields a layer applies.
#[derive(Debug, Clone, Copy, PartialEq, Eq, Hash)]
pub enum Source {
    /// A record: the one the occurrence places, or a component it expanded.
    Record(RecordId),
    /// A property layer, by its index into the index's overrides.
    Override(u32),
    /// Saved derived data, by its index into the index's derived entries.
    Derived(u32),
    /// The values the occurrence's component properties bind, by index into `bound`.
    Bound(u32),
    /// The name a swapped instance takes from its replacement: the variant set's, by its
    /// record, or without one the name the replacement already gave it.
    DefaultName(Option<RecordId>),
    /// An instance's complete assignment list: its record's, then those its owners address to
    /// it, by index into `assignment_lists`.
    Assignments(u32),
}

bitflags::bitflags! {
    /// Which of an entry's fields a layer applies: every one when empty.
    #[derive(Debug, Clone, Copy, PartialEq, Eq, Hash, Default)]
    pub struct FieldFilter: u8 {
        /// Leaves out a component's identity and how it sits in its parent, which an instance
        /// of it does not take (`UNINHERITED_COMPONENT_FIELDS` in `instance-overrides/fields.ts`).
        const INHERITED = 1;
        /// Leaves out what a swapped root copied from the component its swap replaced: that
        /// component's paint and bindings, its size on an axis the replacement binds, and the
        /// fields the record holds as that component has them.
        const REPLACED_COPIES = 2;
        /// Only the distances a uniform scale multiplies, which an instance record keeps placed.
        const SCALED = 4;
        /// Only the size the file keeps for an instance.
        const SIZE = 8;
        /// Only an instance's variable modes, which it claims on its own root as an owner
        /// claims a layer's fields (`ownModeClaims` in `instance-overrides/layers.ts`).
        const MODES = 16;
        /// Leaves out the modes a swapped root copied from the component its swap replaced,
        /// keeping its own over the replacement's (`modesKeptBySwap` in `occurrence/swapped.ts`).
        const REPLACED_MODES = 32;
        /// Only what the instance record keeps placed itself, not the component's own fields.
        const PLACED = Self::SCALED.bits() | Self::SIZE.bits() | Self::MODES.bits();
    }
}

/// An entry's fields applied to an occurrence.
#[derive(Debug, Clone, Copy)]
pub struct Layer {
    pub target: OccurrenceId,
    /// The occurrence whose record or override applied it: the target, or an instance around it.
    pub owner: OccurrenceId,
    /// The record the target stands for where the layer lands: a component it expanded, while
    /// that component's own layers apply, else its own.
    pub record: RecordId,
    /// The depth of the owner that applied it: deeper owners are inner ones.
    pub rank: u32,
    pub source: Source,
    pub only: FieldFilter,
}

/// What owners do to the expanded page, in the order they do it.
#[derive(Debug, Clone, Copy)]
pub enum Step {
    Layer(Layer),
    /// An instance placed at a uniform scale multiplies the distances of everything it expanded.
    Scale {
        owner: OccurrenceId,
        factor: f64,
    },
    /// An instance placed at another size than its component moves and resizes its layers by
    /// their constraints, from the component's size to the size its record keeps.
    Resize {
        owner: OccurrenceId,
        record: RecordId,
        /// Whether a `Step::Fit` follows for the owner, as a swapped instance.
        swapped: bool,
    },
    /// A swapped instance, once the owner that chose its replacement placed its layers,
    /// takes the replacement's size on each axis it hugs (`fitSwappedLayer`).
    Fit {
        swapped: OccurrenceId,
        record: RecordId,
    },
}

/// A swapped instance waiting for the layers of the owner that chose its replacement.
#[derive(Clone, Copy)]
struct PendingFit {
    owner_rank: u32,
    swapped: OccurrenceId,
    record: RecordId,
}

/// Values an occurrence takes from the component properties its record binds, each with the rank
/// of the owner whose assignment set it, or `NONE` for a definition's default.
#[derive(Debug, Clone, Copy, Default)]
pub struct Bound {
    pub visible: Option<(bool, u32)>,
    /// The characters, as the span of their bytes in the message.
    pub text: Option<(Span, u32)>,
}

/// What the expansion could not resolve.
#[derive(Debug, Default, Clone, Copy)]
pub struct Unresolved {
    /// Property layers whose path names no single occurrence.
    pub properties: u32,
    /// Derived entries whose path names no single occurrence.
    pub derived: u32,
    /// Swaps and assignments whose path names no single record.
    pub structural: u32,
    /// Instances left out because their component would contain itself.
    pub loops: u32,
    pub missing_components: u32,
    /// Swaps addressed to a layer that is not an instance.
    pub swaps_on_non_instances: u32,
    /// Layers left out because they sit deeper than `MAX_DEPTH`.
    pub too_deep: u32,
}

/// A swap or assignment, addressed relative to the expansion that receives it.
#[derive(Clone, Copy)]
struct Structural {
    rank: u32,
    owner: RecordId,
    path: Run,
    swap: u64,
    assignments: Run,
    /// The entry that holds the assignments.
    entry: Source,
    /// Set while it looks for its next segment in slot content: its place in `slot_searches`.
    search: Option<usize>,
}

#[derive(Clone, Copy)]
struct Binding {
    definition: u64,
    value: Value,
    /// The rank of the owner whose assignment set it; `NONE` for a default.
    rank: u32,
    /// The record whose assignment set it; `RecordId::NONE` for a default.
    owner: RecordId,
}

#[derive(Clone, Copy, PartialEq, Eq)]
enum Reading {
    Main,
    Instance,
}

impl Reading {
    /// Figma keeps a component's layers at the defaults of its own properties. A variant's layers
    /// can differ from the set's, whose text and visibility only its instances then show; an
    /// instance keeps its variant's swapped icon with the overrides in it (desktop 126).
    fn takes_default(self, definition: &Definition, value: Value) -> bool {
        definition.parent == NO_GUID
            || value.slot != NO_GUID
            || (self == Self::Instance && value.component == NO_GUID)
    }
}

/// A component an expansion entered, and the record whose layer or default chose it.
#[derive(Debug, Clone, Copy)]
pub(crate) struct Choice {
    pub owner: u64,
    pub component: u64,
    /// A component defined inside the definition being repaired, which holds it rather than
    /// choosing it (`crate::loops`).
    pub held: bool,
}

/// A component being expanded, for the loop rule.
struct Entered {
    component: u64,
    rank: u32,
    chosen_at: u32,
}

struct Group {
    assignments: Run,
    rank: u32,
    owner: RecordId,
    /// The entry that holds the assignments.
    entry: Source,
}

pub struct Expansion<'a> {
    index: &'a Index,
    /// The page expanded, whose slot content frames are not its layers; none for a component or
    /// an instance.
    page: Option<RecordId>,
    pub occurrences: TiVec<OccurrenceId, Occurrence>,
    pub steps: Vec<Step>,
    pub bound: Vec<Bound>,
    /// The entries whose `componentPropAssignments` make up an instance's assignment list, in
    /// order: `Source::Record` or `Source::Override`.
    pub assignment_lists: Vec<Vec<Source>>,
    /// The content frame each occurrence flagged as a slot shows, in tree order.
    pub slots: BTreeMap<OccurrenceId, RecordId>,
    /// The layers each `Step::Scale`, by its index in `steps`, leaves as they are: ranges apart
    /// from each other, in tree order.
    placed: HashMap<usize, Vec<Range<OccurrenceId>>>,
    pub unresolved: Unresolved,
    entered: Vec<Entered>,
    fits: Vec<PendingFit>,
    /// The searches of slot content for what the layers above it hold nowhere.
    slot_searches: Vec<SlotSearch>,
    /// Instances the document's loop repair left out of their definitions (`crate::loops`).
    left_out: &'a GuidSet,
    /// Every component chosen, while a repair discovers a definition's choices.
    choices: Option<Vec<Choice>>,
}

impl<'a> Expansion<'a> {
    /// The index the expansion's records belong to.
    pub fn index(&self) -> &'a Index {
        self.index
    }

    /// Expands a page: its layers, leaving out the slot content frames kept on it.
    pub(crate) fn page(index: &'a Index, left_out: &'a GuidSet, page: RecordId) -> Self {
        Expansion::from(index, left_out, page, Some(page), false)
    }

    /// Expands a component or an instance on its own, as the reader's `interpretComponent` and
    /// `interpretInstance` do. `record` must be a position in `index`, as
    /// `Document::expand_record` checks.
    pub(crate) fn record(index: &'a Index, left_out: &'a GuidSet, record: RecordId) -> Self {
        Expansion::from(index, left_out, record, None, false)
    }

    /// The layers of the slot content that `assignments` name, inside `owner`. Figma saves content
    /// an instance assigned at the size it shows, the instance's scale included, unlike the
    /// component's own layers (`assignedContentLayers`).
    fn assigned_content(&self, owner: OccurrenceId, assignments: Run) -> Vec<Range<OccurrenceId>> {
        let assigned: Vec<RecordId> = self.index.assignments[assignments.range()]
            .iter()
            .filter_map(|assignment| assignment.value)
            .filter(|value| value.slot != NO_GUID)
            .filter_map(|value| self.index.find(value.slot))
            .collect();
        if assigned.is_empty() {
            return Vec::new();
        }
        let mut placed: Vec<Range<OccurrenceId>> = Vec::new();
        for (&slot, content) in self.slots.range(owner..) {
            // A slot inside another that shows assigned content is already part of it.
            let inside = placed.last().is_some_and(|layers| slot < layers.end);
            if !inside && assigned.contains(content) {
                placed.push(OccurrenceId(slot.0 + 1)..self.occurrences[slot].end);
            }
        }
        placed
    }

    /// Whether the scale at `step` applies to an occurrence inside its owner.
    pub(crate) fn scales(&self, step: usize, occurrence: OccurrenceId) -> bool {
        self.placed.get(&step).is_none_or(|placed| {
            let next = placed.partition_point(|layers| layers.end <= occurrence);
            placed
                .get(next)
                .is_none_or(|layers| occurrence < layers.start)
        })
    }

    /// The components a definition's expansion enters, with the record that chose each.
    pub(crate) fn choices(
        index: &'a Index,
        left_out: &'a GuidSet,
        record: RecordId,
    ) -> Vec<Choice> {
        Expansion::from(index, left_out, record, None, true)
            .choices
            .unwrap_or_default()
    }

    /// An expansion of nothing, for reading records on their own.
    pub(crate) fn none(index: &'a Index, left_out: &'a GuidSet) -> Self {
        Expansion::empty(index, left_out, None, false)
    }

    fn empty(
        index: &'a Index,
        left_out: &'a GuidSet,
        page: Option<RecordId>,
        discover: bool,
    ) -> Self {
        Expansion {
            index,
            page,
            occurrences: TiVec::new(),
            steps: Vec::new(),
            bound: Vec::new(),
            assignment_lists: Vec::new(),
            slots: BTreeMap::new(),
            placed: HashMap::new(),
            unresolved: Unresolved::default(),
            entered: Vec::new(),
            fits: Vec::new(),
            slot_searches: Vec::new(),
            left_out,
            choices: discover.then(Vec::new),
        }
    }

    fn from(
        index: &'a Index,
        left_out: &'a GuidSet,
        root: RecordId,
        page: Option<RecordId>,
        discover: bool,
    ) -> Self {
        let mut expansion = Expansion::empty(index, left_out, page, discover);
        expansion.expand(root, &[], Vec::new(), 0, None, OccurrenceId::NONE, None);
        expansion
    }

    fn layer(
        &mut self,
        owner: OccurrenceId,
        target: OccurrenceId,
        record: RecordId,
        rank: u32,
        source: Source,
        only: FieldFilter,
    ) {
        self.steps.push(Step::Layer(Layer {
            target,
            owner,
            record,
            rank,
            source,
            only,
        }));
    }

    fn push(&mut self, record: RecordId, parent: OccurrenceId) -> OccurrenceId {
        let at = self.occurrences.push_and_get_key(Occurrence {
            record,
            parent,
            first_child: OccurrenceId::NONE,
            last_child: OccurrenceId::NONE,
            next_sibling: OccurrenceId::NONE,
            flags: OccurrenceFlags::empty(),
            component: RecordId::NONE,
            main: RecordId::NONE,
            expands: NO_GUID,
            end: OccurrenceId(0),
        });
        if parent != OccurrenceId::NONE {
            let last = self.occurrences[parent].last_child;
            if last == OccurrenceId::NONE {
                self.occurrences[parent].first_child = at;
            } else {
                self.occurrences[last].next_sibling = at;
            }
            self.occurrences[parent].last_child = at;
        }
        at
    }

    /// A component and its override key both address the root of an instance's expansion.
    fn component_keys(&self, guid: u64, keys: &mut Vec<u64>) {
        if guid == NO_GUID {
            return;
        }
        if !keys.contains(&guid) {
            keys.push(guid);
        }
        if let Some(component) = self.index.find(guid) {
            let key = self.index.records[component].override_key;
            if key != NO_GUID && !keys.contains(&key) {
                keys.push(key);
            }
        }
    }

    /// The override key of the component an instance finally expands, following components that
    /// are themselves instances: the reader's `mainComponentOverrideKey`, which also addresses the
    /// root.
    fn final_override_key(&self, component: u64) -> Option<u64> {
        let mut record = self.index.find(component)?;
        // A chain of instances ends at a component; a damaged one may loop.
        for _ in 0..64 {
            if !self.index.is_instance(record) {
                break;
            }
            match self.index.find(self.index.records[record].component) {
                Some(inner) => record = inner,
                None => break,
            }
        }
        let key = self.index.records[record].override_key;
        (key != NO_GUID).then_some(key)
    }

    /// Whether expanding `component`, chosen by the owner at `chosen_at`, would put it inside
    /// itself: it is being expanded already, and nothing chosen since came from further out.
    fn closes_loop(&self, component: u64, chosen_at: u32) -> bool {
        let Some(at) = self
            .entered
            .iter()
            .rposition(|entry| entry.component == component)
        else {
            return false;
        };
        let rank = self.entered[at].rank;
        chosen_at >= rank
            && self.entered[at + 1..]
                .iter()
                .all(|later| later.chosen_at >= rank)
    }

    /// Expands one record. Returns false for a record past `MAX_DEPTH` and for an instance left
    /// out because its component would contain itself. With `merge`, the record is a component
    /// standing in as an instance's base, whose children become that occurrence's children.
    #[expect(
        clippy::too_many_arguments,
        clippy::too_many_lines,
        reason = "one recursive step carries the whole occurrence it expands"
    )]
    fn expand(
        &mut self,
        record: RecordId,
        bindings: &[Binding],
        layers: Vec<Structural>,
        rank: u32,
        chosen_at: Option<u32>,
        parent: OccurrenceId,
        merge: Option<OccurrenceId>,
    ) -> bool {
        if rank > MAX_DEPTH {
            self.unresolved.too_deep += 1;
            return false;
        }
        let index = self.index;
        let r = &index.records[record];
        let ids = &index.ids;
        let is_instance = index.is_instance(record);
        let is_component = index.is_component(record);
        // The swapped instances this record's subtree queues come after this mark.
        let fits_from = self.fits.len();

        // The component and slot content the enclosing scope's properties bind.
        let mut component = r.component;
        // The rank and record of the owner whose assignment chose the component.
        let mut component_chosen_at: Option<(u32, RecordId)> = None;
        let mut slot = NO_GUID;
        let mut bound = Bound::default();
        for reference in &index.references[r.references.range()] {
            let Some(binding) = bindings
                .iter()
                .find(|binding| binding.definition == reference.definition)
            else {
                continue;
            };
            if reference.field == ids.field_symbol && binding.value.component != NO_GUID {
                component = binding.value.component;
                if binding.rank != NONE {
                    component_chosen_at = Some((binding.rank, binding.owner));
                }
            } else if reference.field == ids.field_slot && binding.value.slot != NO_GUID {
                slot = binding.value.slot;
            } else if reference.field == ids.field_visible
                && let Some(visible) = binding.value.boolean
            {
                bound.visible = Some((visible, binding.rank));
            } else if reference.field == ids.field_text
                && let Some(text) = binding.value.text
            {
                bound.text = Some((text, binding.rank));
            }
        }
        if index.find(slot).is_none() {
            slot = NO_GUID;
        }

        let entered = is_component || chosen_at.is_some();
        if entered {
            self.entered.push(Entered {
                component: r.guid,
                rank,
                chosen_at: chosen_at.unwrap_or(rank),
            });
        }

        // The record's own structural layers, then those routed to it; inner owners first.
        let mut structural: Vec<Structural> = Vec::new();
        for at in r.overrides.range() {
            let entry = &index.overrides[at];
            if entry.path.length != 0 && (entry.swap != NO_GUID || entry.assignments.length != 0) {
                structural.push(Structural {
                    rank,
                    owner: record,
                    path: entry.path,
                    swap: entry.swap,
                    assignments: entry.assignments,
                    entry: Source::Override(at as u32),
                    search: None,
                });
            }
        }
        structural.extend(layers);
        structural.sort_by_key(|layer| core::cmp::Reverse(layer.rank));

        // Layers addressed to the root choose the component and complete the assignments.
        let mut effective = component;
        let mut keys: Vec<u64> = Vec::new();
        self.component_keys(r.component, &mut keys);
        self.component_keys(effective, &mut keys);
        let mut groups = vec![Group {
            assignments: r.assignments,
            rank,
            owner: record,
            entry: Source::Record(record),
        }];
        let mut descendant: Vec<Structural> = Vec::new();
        // The rank and record of the owner whose swap chose the component.
        let mut swapped_at: Option<(u32, RecordId)> = None;
        // Whether an outer decision replaced a component on the way to the one it expands.
        let mut replaced = component != r.component && r.component != NO_GUID;
        for layer in structural {
            let to_root =
                layer.path.length == 0 || keys.contains(&index.guids[layer.path.start as usize]);
            if !to_root || layer.path.length > 1 {
                descendant.push(if to_root {
                    Structural {
                        path: layer.path.tail(),
                        ..layer
                    }
                } else {
                    layer
                });
                continue;
            }
            if layer.swap != NO_GUID {
                // OpenPencil saved instances of missing components without one, some swapped for
                // themselves, which leaves them as they are.
                let missing_component_for_itself =
                    is_instance && r.component == NO_GUID && layer.swap == r.guid;
                if effective == NO_GUID && !is_instance {
                    self.unresolved.swaps_on_non_instances += 1;
                } else if !missing_component_for_itself {
                    replaced |= effective != NO_GUID && effective != layer.swap;
                    effective = layer.swap;
                    swapped_at = Some((layer.rank, layer.owner));
                    self.component_keys(effective, &mut keys);
                }
            }
            if layer.assignments.length != 0 {
                groups.push(Group {
                    assignments: layer.assignments,
                    rank: layer.rank,
                    owner: layer.owner,
                    entry: layer.entry,
                });
            }
        }

        let (choice_rank, chooser) = swapped_at.or(component_chosen_at).unwrap_or((rank, record));
        if effective != NO_GUID
            && let Some(choices) = &mut self.choices
        {
            choices.push(Choice {
                owner: index.records[chooser].guid,
                component: effective,
                held: false,
            });
        }
        if effective != NO_GUID && self.closes_loop(effective, choice_rank) {
            self.unresolved.loops += 1;
            if entered {
                self.entered.pop();
            }
            return false;
        }

        let me = merge.unwrap_or_else(|| self.push(record, parent));
        if merge.is_none() {
            self.occurrences[me].expands = effective;
        }
        let mut dangling = false;
        let mut has_base = false;
        if effective != NO_GUID {
            // An instance standing in for a component that the repair left out reads as gone, as
            // it is once the repair is saved.
            let base = index
                .find(effective)
                .filter(|_| !self.left_out.contains(&effective));
            let expanded = match base {
                Some(base) => {
                    let mut routed: Vec<Structural> = groups
                        .iter()
                        .filter(|group| group.assignments.length != 0)
                        .map(|group| Structural {
                            rank: group.rank,
                            owner: group.owner,
                            path: Run::default(),
                            swap: NO_GUID,
                            assignments: group.assignments,
                            entry: group.entry,
                            search: None,
                        })
                        .collect();
                    routed.extend(descendant);
                    self.expand(
                        base,
                        &[],
                        routed,
                        rank + 1,
                        Some(choice_rank),
                        OccurrenceId::NONE,
                        Some(me),
                    )
                }
                None => {
                    self.unresolved.missing_components += 1;
                    false
                }
            };
            if expanded {
                has_base = true;
                if merge.is_none() {
                    self.occurrences[me].component =
                        index.find(effective).unwrap_or(RecordId::NONE);
                    if r.component != effective && is_instance {
                        self.occurrences[me].flags |= OccurrenceFlags::SWAPPED;
                    }
                }
                self.occurrences[me].flags |= OccurrenceFlags::INSTANCE;
            } else {
                dangling = true;
                self.occurrences[me].flags |= OccurrenceFlags::DANGLING;
            }
        } else if slot != NO_GUID {
            self.occurrences[me].flags |= OccurrenceFlags::SLOT;
            if let Some(content) = index.find(slot) {
                self.slots.insert(me, content);
                self.expand_children(content, &[], descendant, rank, me);
            }
        } else if is_component {
            // A component definition starts a binding scope: its defaults, then assignments.
            let reading = if chosen_at.is_some() {
                Reading::Instance
            } else {
                Reading::Main
            };
            let mut scope: Vec<Binding> = index.definitions[r.definitions.range()]
                .iter()
                .filter(|definition| definition.id != NO_GUID)
                .filter_map(|definition| {
                    let value = definition.initial?;
                    reading.takes_default(definition, value).then_some(Binding {
                        definition: definition.id,
                        value,
                        rank: NONE,
                        owner: RecordId::NONE,
                    })
                })
                .collect();
            for group in &groups {
                for assignment in &index.assignments[group.assignments.range()] {
                    let Some(value) = assignment.value else {
                        continue;
                    };
                    if assignment.definition == NO_GUID {
                        continue;
                    }
                    let binding = Binding {
                        definition: assignment.definition,
                        value,
                        rank: group.rank,
                        owner: group.owner,
                    };
                    match scope
                        .iter_mut()
                        .find(|entry| entry.definition == assignment.definition)
                    {
                        Some(entry) => *entry = binding,
                        None => scope.push(binding),
                    }
                }
            }
            self.expand_children(record, &scope, descendant, rank, me);
        } else {
            self.expand_children(record, bindings, descendant, rank, me);
        }

        if merge.is_some() && !has_base {
            self.occurrences[me].main = record;
        }

        // The record is the top layer of its own root; a component standing in as a base gives
        // the instance only what an instance takes from its component.
        let inherited = if merge.is_some() {
            FieldFilter::INHERITED
        } else {
            FieldFilter::empty()
        };
        let swapped_root = has_base && r.component != effective && is_instance;
        let mut swapped_modes = FieldFilter::empty();
        swapped_modes.set(FieldFilter::REPLACED_MODES, swapped_root);
        let mut own = inherited | swapped_modes;
        own.set(FieldFilter::REPLACED_COPIES, swapped_root);
        self.layer(me, me, record, rank, Source::Record(record), own);
        if merge.is_none() && (bound.visible.is_some() || bound.text.is_some()) {
            self.bound.push(bound);
            self.layer(
                me,
                me,
                record,
                rank,
                Source::Bound(self.bound.len() as u32 - 1),
                FieldFilter::empty(),
            );
        }
        if merge.is_none() && is_instance {
            self.assignment_lists
                .push(groups.iter().map(|group| group.entry).collect());
            let list = self.assignment_lists.len() as u32 - 1;
            self.layer(
                me,
                me,
                record,
                rank,
                Source::Assignments(list),
                FieldFilter::empty(),
            );
        }
        // A swapped instance without a name of its own takes its replacement's default name.
        if has_base && replaced {
            // A variant takes its set's name; an instance standing in as a component keeps its own.
            let named = index.find(effective).and_then(|base| {
                let set = index.parent(base)?;
                (!index.is_instance(base)
                    && index.records[set].flags.contains(RecordFlags::STATE_GROUP))
                .then_some(set)
            });
            self.layer(
                me,
                me,
                record,
                rank,
                Source::DefaultName(named),
                FieldFilter::empty(),
            );
        }

        // Property layers and saved derived data, placed onto the built subtree.
        let mut root_keys: Vec<u64> = Vec::new();
        self.component_keys(effective, &mut root_keys);
        self.component_keys(r.component, &mut root_keys);
        if let Some(key) = self.final_override_key(effective)
            && !root_keys.contains(&key)
        {
            root_keys.push(key);
        }
        // The modes an instance record sets are its claim on its own root.
        if is_instance && r.component != NO_GUID {
            self.layer(
                me,
                me,
                record,
                rank,
                Source::Record(record),
                inherited | FieldFilter::MODES | swapped_modes,
            );
        }
        for at in r.overrides.range() {
            let entry = &index.overrides[at];
            if !entry.has_properties || entry.path.length == 0 {
                continue;
            }
            let path = &index.guids[entry.path.range()];
            // A dangling instance keeps only layers addressed to itself.
            if dangling && !(path.len() == 1 && root_keys.contains(&path[0])) {
                continue;
            }
            match self.resolve(me, path, &root_keys) {
                // What a component's own layers set on its root is part of the component.
                Some(target) if target == me => {
                    self.layer(
                        me,
                        me,
                        record,
                        rank,
                        Source::Override(at as u32),
                        inherited | swapped_modes,
                    );
                }
                Some(target) => {
                    let lands_on = self.occurrences[target].record;
                    self.layer(
                        me,
                        target,
                        lands_on,
                        rank,
                        Source::Override(at as u32),
                        FieldFilter::empty(),
                    );
                }
                None => self.unresolved.properties += 1,
            }
        }
        // The swapped instances below whose swapping owner is this record or one it expands; a
        // component standing in as an instance's base leaves them to that instance.
        if merge.is_none() {
            let queued = self.fits.split_off(fits_from);
            let (due, waiting): (Vec<PendingFit>, _) =
                queued.into_iter().partition(|fit| fit.owner_rank >= rank);
            self.fits.extend(waiting);
            // Outer instances first: a fit resizes the layers below it, whose own fits start there.
            self.steps
                .extend(due.into_iter().rev().map(|fit| Step::Fit {
                    swapped: fit.swapped,
                    record: fit.record,
                }));
        }
        // Expansion is in component space; the record's own distances are already placed.
        if r.scale != 1.0 {
            let placed = self.assigned_content(me, r.assignments);
            if !placed.is_empty() {
                self.placed.insert(self.steps.len(), placed);
            }
            self.steps.push(Step::Scale {
                owner: me,
                factor: f64::from(r.scale),
            });
            self.layer(
                me,
                me,
                record,
                rank,
                Source::Record(record),
                // A swapped instance restores only the distances it keeps (`unedited`).
                own | FieldFilter::SCALED,
            );
        }
        if has_base {
            self.steps.push(Step::Resize {
                owner: me,
                record,
                swapped: swapped_root && merge.is_none(),
            });
        }
        // The size the file keeps for an instance is its own content laid out.
        if is_instance {
            self.layer(
                me,
                me,
                record,
                rank,
                Source::Record(record),
                inherited | FieldFilter::SIZE,
            );
        }
        if !dangling {
            for at in r.derived.range() {
                let path = &index.guids[index.derived[at].path.range()];
                match self.resolve(me, path, &root_keys) {
                    // The placed root's bounds belong to the record itself.
                    Some(target) if target == me => {}
                    Some(target) => {
                        let lands_on = self.occurrences[target].record;
                        self.layer(
                            me,
                            target,
                            lands_on,
                            rank,
                            Source::Derived(at as u32),
                            FieldFilter::empty(),
                        );
                    }
                    None => self.unresolved.derived += 1,
                }
            }
        }

        // A component expanded as an instance's base is fitted, if at all, as that instance. One
        // its own record or a property's default chose waits for its parent at least, whose
        // layout it fills in, not for a sibling finishing at the same rank; a read's root fits
        // now, since no owner above it is read.
        if swapped_root && merge.is_none() {
            match rank.checked_sub(1) {
                Some(parent_rank) => self.fits.push(PendingFit {
                    owner_rank: choice_rank.min(parent_rank),
                    swapped: me,
                    record,
                }),
                None => self.steps.push(Step::Fit {
                    swapped: me,
                    record,
                }),
            }
        }
        if merge.is_none() {
            self.occurrences[me].end = self.occurrences.next_key();
        }
        if entered {
            self.entered.pop();
        }
        true
    }

    /// Expands a record's children, each with the structural layers routed to it.
    fn expand_children(
        &mut self,
        parent: RecordId,
        bindings: &[Binding],
        layers: Vec<Structural>,
        rank: u32,
        me: OccurrenceId,
    ) {
        let index = self.index;
        let mut routed = self.route(parent, layers);
        let at_page = Some(parent) == self.page;
        for &child in index.children(parent) {
            // Slot content is placed through the instance assigning it, never as a page's layer.
            let flags = index.records[child].flags;
            if at_page && flags.contains(RecordFlags::SLOT_CONTENT) {
                continue;
            }
            // A deleted style stays in the file for the layers that used it, never as a layer.
            if flags.contains(RecordFlags::DELETED_STYLE) {
                continue;
            }
            if self.left_out.contains(&index.records[child].guid) {
                self.unresolved.loops += 1;
                continue;
            }
            let own = routed.remove(&child).unwrap_or_default();
            self.expand(child, bindings, own, rank + 1, None, me, None);
        }
    }

    fn matches(&self, record: RecordId, guid: u64) -> bool {
        let record = &self.index.records[record];
        guid != NO_GUID && (record.guid == guid || record.override_key == guid)
    }

    /// Resolves a property layer's path from its owner to the occurrence it addresses.
    fn resolve(
        &self,
        owner: OccurrenceId,
        path: &[u64],
        root_keys: &[u64],
    ) -> Option<OccurrenceId> {
        let mut target = owner;
        for (at, &guid) in path.iter().enumerate() {
            if at == 0 && root_keys.contains(&guid) {
                continue;
            }
            target = self.find_segment(target, guid)?;
        }
        Some(target)
    }

    /// Finds a segment among an occurrence's descendants, never inside a nested instance.
    fn find_segment(&self, root: OccurrenceId, guid: u64) -> Option<OccurrenceId> {
        let mut found = None;
        let mut count = 0;
        let mut stack: Vec<OccurrenceId> = self.children_of(root).collect();
        while let Some(node) = stack.pop() {
            let occurrence = &self.occurrences[node];
            if self.matches(occurrence.record, guid) {
                count += 1;
                found = Some(node);
                continue;
            }
            if occurrence.flags.contains(OccurrenceFlags::INSTANCE) {
                continue;
            }
            stack.extend(self.children_of(node));
        }
        if count == 1 { found } else { None }
    }

    /// An occurrence's children in order.
    pub fn children_of(&self, occurrence: OccurrenceId) -> impl Iterator<Item = OccurrenceId> + '_ {
        let first = self.occurrences[occurrence].first_child.some();
        core::iter::successors(first, |&at| self.occurrences[at].next_sibling.some())
    }

    /// The occurrence and each one holding it, nearest first.
    pub fn ancestors(&self, occurrence: OccurrenceId) -> impl Iterator<Item = OccurrenceId> + '_ {
        core::iter::successors(Some(occurrence), |&at| self.occurrences[at].parent.some())
    }
}
