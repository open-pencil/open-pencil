//! The layers a document's pages hold, each with its id, its parent, its children, and the
//! component it shows, built as `materializeReader` builds them
//! (`packages/fig/src/document/materialize.ts`), without edits made since the file was read.
//!
//! A page brings the components it uses, wherever the file keeps them, with the containers above
//! them. A layer keeps its record's GUID. A copy inside an instance is named after the instance
//! and the component layers leading to it (`packages/scene-graph/src/instances/layer-ids.ts`),
//! and a record placed again, such as slot content two instances share, takes a counter id.

mod copies;
mod generated;
mod links;
mod naming;
mod order;
mod overrides;
mod plan;
mod reach;
mod records;
mod source;
#[cfg(test)]
mod tests;
mod types;

use core::fmt;
use std::collections::{HashMap, HashSet};

use open_pencil_fig::expand::{Occurrence, OccurrenceFlags, OccurrenceId};
use open_pencil_fig::index::{RecordFlags, RecordId};
use open_pencil_fig::{Document, Expansion};

use copies::{Copies, Matcher};
pub use links::Links;
use order::Order;
pub use overrides::{Fields, OverriddenField, Overrides};
use plan::{Plan, Planned};
use reach::{Reach, Reached};
pub use source::SourceMetadata;
pub use types::Generated;
use types::Types;

use crate::variables::{Id, ReadError};

#[derive(Debug, Clone, PartialEq, Eq)]
pub enum Error {
    /// The document's records could not be read.
    Fig(open_pencil_fig::Error),
    /// The document's variables could not be read.
    Variables(ReadError),
    /// The document has no such page.
    NoPage,
    /// A component that needs itself, which the document's repair should have left out.
    ComponentCycle,
    /// A layer whose component, or component layer, was never built.
    Unmatched,
}

impl fmt::Display for Error {
    fn fmt(&self, formatter: &mut fmt::Formatter<'_>) -> fmt::Result {
        match self {
            Self::Fig(error) => error.fmt(formatter),
            Self::Variables(error) => error.fmt(formatter),
            Self::NoPage => formatter.write_str("the document has no such page"),
            Self::ComponentCycle => formatter.write_str("a component needs itself"),
            Self::Unmatched => formatter.write_str("a layer's component was never built"),
        }
    }
}

impl core::error::Error for Error {}

impl From<open_pencil_fig::Error> for Error {
    fn from(error: open_pencil_fig::Error) -> Self {
        Self::Fig(error)
    }
}

impl From<ReadError> for Error {
    fn from(error: ReadError) -> Self {
        Self::Variables(error)
    }
}

/// A layer's position in its tree.
#[derive(Debug, Clone, Copy, PartialEq, Eq, Hash)]
pub struct LayerId(usize);

/// An occurrence, by the expansion it is in.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub struct Place {
    part: usize,
    occurrence: OccurrenceId,
}

/// Where a layer's fields come from.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum Source {
    /// A container read for what it holds, without its other layers.
    Record(RecordId),
    Placed(Place),
    /// A layer the object at a record is drawn with.
    Generated(RecordId, Generated),
}

#[derive(Debug, Clone)]
pub struct Layer {
    pub id: Id,
    /// The layer holding it, or `None` for a page.
    pub parent: Option<LayerId>,
    pub children: Vec<LayerId>,
    /// The component an instance shows.
    pub component: Option<LayerId>,
    /// For a copy, the outermost instance it is in, which starts its id.
    pub owner: Option<LayerId>,
    pub source: Source,
}

/// An expanded page, component, or other tree, with the layer each occurrence became.
struct Part<'d> {
    expansion: Expansion<'d>,
    layers: Vec<Option<LayerId>>,
}

/// The layers of the pages loaded so far.
pub struct Tree<'d> {
    document: &'d Document,
    reach: Reach<'d>,
    parts: Vec<Part<'d>>,
    layers: Vec<Layer>,
    /// The first layer of each record that is a layer of its own.
    of_record: HashMap<RecordId, LayerId>,
    components: HashMap<RecordId, Place>,
    types: Types,
    /// The layers that keep their records whole: those no component or instance holds.
    whole: HashSet<LayerId>,
    /// Pages loaded, by record.
    loaded: HashSet<RecordId>,
    /// The next counter id to try.
    next_id: u32,
}

impl core::ops::Index<LayerId> for Tree<'_> {
    type Output = Layer;

    fn index(&self, layer: LayerId) -> &Layer {
        &self.layers[layer.0]
    }
}

/// What one load reads of the pages.
#[derive(Default)]
struct Load {
    /// Trees read whole, in page order.
    roots: Vec<Place>,
    /// The roots whose instances are built as layers: those outside a component read only as a
    /// container, whose instances wait until it is read whole.
    placing: Vec<Place>,
    containers: Vec<LayerId>,
}

/// How a tree's layers are created.
struct Building {
    root: OccurrenceId,
    copies: Copies,
}

impl<'d> Tree<'d> {
    /// The document's pages without their layers, and the styles it lists as its own, which open
    /// with it.
    pub fn open(document: &'d Document) -> Result<Self, Error> {
        let mut tree = Self {
            document,
            reach: Reach::new(document),
            parts: Vec::new(),
            layers: Vec::new(),
            of_record: HashMap::new(),
            components: HashMap::new(),
            types: Types::of(&document.schema),
            whole: HashSet::new(),
            loaded: HashSet::new(),
            next_id: 1,
        };
        // The graph's first page takes a counter id, before the file's pages replace it.
        tree.counter_id();
        let styles = document.index.records.iter_enumerated();
        let styles = styles.filter(|(_, record)| record.flags.contains(RecordFlags::STYLE));
        tree.load(styles.map(|(at, _)| at).collect(), Order::Position)?;
        Ok(tree)
    }

    /// Adds a page's layers, by its position in the document's saved page order, with the
    /// components it uses; a page loaded before is left as it is. A load that fails leaves no tree to go on with.
    pub fn load_page(mut self, page: usize) -> Result<Self, Error> {
        let record = *self.document.index.pages.get(page).ok_or(Error::NoPage)?;
        if !self.loaded.insert(record) {
            return Ok(self);
        }
        // An earlier load may have built some of the components Figma's internal page holds.
        let internal = self.document.record(record)?.internal_only() == Some(true);
        let order = if internal {
            Order::Rank
        } else {
            Order::Position
        };
        self.load(vec![record], order)?;
        Ok(self)
    }

    pub fn layers(&self) -> &[Layer] {
        &self.layers
    }

    pub fn ids(&self) -> impl Iterator<Item = LayerId> + use<> {
        (0..self.layers.len()).map(LayerId)
    }

    /// What every layer says about component properties, in the order of `layers`.
    pub fn links(&self) -> open_pencil_fig::Result<Vec<Links>> {
        links::links(self)
    }

    /// What each instance changes from its component, by the instance, given what `links` says
    /// about every layer.
    pub fn overrides(&self, links: &[Links]) -> Result<HashMap<LayerId, Overrides>, Error> {
        overrides::overrides(self, links)
    }

    /// What every layer keeps of its record, in the order of `layers`, given what `links` and
    /// `overrides` say.
    pub fn sources(
        &self,
        links: &[Links],
        overrides: &HashMap<LayerId, Overrides>,
    ) -> open_pencil_fig::Result<Vec<SourceMetadata>> {
        source::sources(self, links, overrides)
    }

    fn load(&mut self, needed: Vec<RecordId>, order: Order) -> Result<(), Error> {
        self.reach.start(needed)?;
        let mut load = Load::default();
        for page in 0..self.document.index.pages.len() {
            self.read_page(page, &mut load)?;
        }
        for component in Plan::of(self, &load.roots)? {
            self.build_component(&component)?;
        }
        for &root in &load.placing {
            self.place_instances(root)?;
        }
        for &container in &load.containers {
            self.order_children(container, order);
        }
        Ok(())
    }

    fn read_page(&mut self, page: usize, load: &mut Load) -> Result<(), Error> {
        let record = self.document.index.pages[page];
        if self.reach.of(record) != Reached::Content {
            return self.read_container(record, None, true, load);
        }
        if let Some(expansion) = self.document.expand_page(page) {
            let root = self.push_part(expansion);
            self.read_whole(root, None, true, load);
        }
        Ok(())
    }

    /// Makes the layer of a container read for what it holds, and reads that.
    fn read_container(
        &mut self,
        record: RecordId,
        parent: Option<LayerId>,
        placing: bool,
        load: &mut Load,
    ) -> Result<(), Error> {
        let layer = self.record_layer(record, parent, Source::Record(record));
        load.containers.push(layer);
        let index = &self.document.index;
        let is_page = index.records[record].ty == index.ids.canvas;
        let placing = placing && !self.is_symbol(record);
        for &child in index.children(record) {
            let found = &index.records[child];
            // Slot content is read through the instance assigning it, never as a page's layer.
            let slot = is_page && found.flags.contains(RecordFlags::SLOT_CONTENT);
            if slot || self.is_apart(child) || self.document.left_out().contains(&found.guid) {
                continue;
            }
            match self.reach.of(child) {
                Reached::Not => {}
                Reached::Container => self.read_container(child, Some(layer), placing, load)?,
                // An earlier load built it, with everything it uses.
                Reached::Content if self.components.contains_key(&child) => {}
                Reached::Content => {
                    let root = self.expand(child)?;
                    self.read_whole(root, Some(layer), placing, load);
                }
            }
        }
        Ok(())
    }

    /// The layer of a record outside any instance, made with those it is drawn with if new.
    fn record_layer(
        &mut self,
        record: RecordId,
        parent: Option<LayerId>,
        source: Source,
    ) -> LayerId {
        if let Some(&layer) = self.of_record.get(&record) {
            return layer;
        }
        let layer = self.push_record(record, parent, source);
        self.whole.insert(layer);
        self.push_generated(record, layer);
        layer
    }

    /// Makes the layers of a tree read whole, but for its instances, which wait until the
    /// components they show are built.
    fn read_whole(&mut self, root: Place, parent: Option<LayerId>, placing: bool, load: &mut Load) {
        load.roots.push(root);
        if placing {
            load.placing.push(root);
        }
        let end = self.occurrence(root).end;
        let mut at = root.occurrence;
        while at < end {
            let place = Place {
                occurrence: at,
                ..root
            };
            let placed = self.occurrence(place);
            if placed.main != RecordId::NONE || self.is_apart(placed.record) {
                let known = self.of_record.get(&placed.record).copied();
                self.parts[place.part].layers[usize::from(at)] = known;
                at = placed.end;
                continue;
            }
            let parent = self.parent_layer(root, place, parent);
            let layer = self.record_layer(placed.record, parent, Source::Placed(place));
            self.parts[place.part].layers[usize::from(at)] = Some(layer);
            load.containers.push(layer);
            at = OccurrenceId(at.0 + 1);
        }
    }

    /// The layer above an occurrence of the tree at `root`, which `above` holds.
    fn parent_layer(&self, root: Place, place: Place, above: Option<LayerId>) -> Option<LayerId> {
        if place == root {
            return above;
        }
        let occurrence = self.occurrence(place).parent;
        self.layer_at(Place {
            occurrence,
            ..place
        })
    }

    fn build_component(&mut self, planned: &Planned) -> Result<(), Error> {
        let index = &self.document.index;
        let parent = index.find(index.records[planned.record].parent);
        let parent = parent.and_then(|parent| self.of_record.get(&parent).copied());
        let mut nested = Vec::new();
        self.find_existing(planned.place, parent, &mut nested);
        let root = self.build(planned.place, parent)?;
        for (place, component) in nested {
            self.share_layers(place, component);
        }
        self.components.insert(planned.record, planned.place);
        debug_assert_eq!(self.layer_at(planned.place), Some(root));
        Ok(())
    }

    /// Gives a component's occurrences the layers their records already have, down to its
    /// instances, and lists the definitions inside it that are built already.
    fn find_existing(
        &mut self,
        place: Place,
        parent: Option<LayerId>,
        nested: &mut Vec<(Place, Place)>,
    ) {
        let record = self.occurrence(place).record;
        let known = self.of_record.get(&record).copied();
        let existing = known.filter(|&layer| self[layer].parent == parent);
        self.parts[place.part].layers[usize::from(place.occurrence)] = existing;
        if existing.is_some()
            && self.is_symbol(record)
            && let Some(&component) = self.components.get(&record)
        {
            nested.push((place, component));
        } else if self.occurrence(place).main == RecordId::NONE {
            for child in self.children(place) {
                self.find_existing(child, existing, nested);
            }
        }
    }

    /// Gives a definition's occurrences inside another expansion the layers it was built with.
    fn share_layers(&mut self, place: Place, built: Place) {
        self.parts[place.part].layers[usize::from(place.occurrence)] = self.layer_at(built);
        for (child, counterpart) in self.pairs(place, built) {
            if let Some(counterpart) = counterpart {
                self.share_layers(child, counterpart);
            }
        }
    }

    /// Builds the instances of a tree whose other layers are made.
    fn place_instances(&mut self, root: Place) -> Result<(), Error> {
        let end = self.occurrence(root).end;
        let mut at = root.occurrence;
        while at < end {
            let place = Place {
                occurrence: at,
                ..root
            };
            let placed = self.occurrence(place);
            if self.is_symbol(placed.record) || self.is_apart(placed.record) {
                at = placed.end;
            } else if placed.main != RecordId::NONE {
                if self.layer_at(place).is_none() {
                    let above = self
                        .document
                        .index
                        .find(self.document.index.records[placed.record].parent);
                    let above = above.and_then(|above| self.of_record.get(&above).copied());
                    let parent = self.parent_layer(root, place, above);
                    self.build(place, parent)?;
                }
                at = placed.end;
            } else {
                at = OccurrenceId(at.0 + 1);
            }
        }
        Ok(())
    }

    /// Creates the layers of an instance or a component (`materializeInstance`).
    fn build(&mut self, root: Place, parent: Option<LayerId>) -> Result<LayerId, Error> {
        let building = Building {
            root: root.occurrence,
            copies: Matcher::copies(self, root)?,
        };
        self.create(&building, root, parent, None, false)
    }

    /// `container` is the innermost instance around the layer. `in_content` is for a layer of
    /// slot content, a record of its own down to any instance in it.
    fn create(
        &mut self,
        building: &Building,
        place: Place,
        parent: Option<LayerId>,
        container: Option<LayerId>,
        in_content: bool,
    ) -> Result<LayerId, Error> {
        let placed = self.occurrence(place);
        let layer = if let Some(existing) = self.layer_at(place) {
            if place.occurrence != building.root && self.is_symbol(placed.record) {
                return Ok(existing);
            }
            // The layer's fields come from the tree that builds it whole.
            self.layers[existing.0].source = Source::Placed(place);
            self.whole.remove(&existing);
            existing
        } else {
            let source = Source::Placed(place);
            let copied = building.copies.get(place.occurrence);
            let layer = match (container, copied) {
                (Some(container), Some(copied)) => {
                    let scope = Place {
                        occurrence: copied.scope,
                        ..place
                    };
                    let scope = self.layer_at(scope).unwrap_or(container);
                    let copy = self.push_copy(scope, copied.layer, parent, source);
                    self.copy_generated(scope, copied.layer, copy);
                    copy
                }
                (Some(_), None) if !in_content => {
                    let id = self.counter_id();
                    let layer = self.push_layer(id, parent, None, source);
                    self.push_generated(placed.record, layer);
                    layer
                }
                _ => {
                    let layer = self.push_record(placed.record, parent, source);
                    self.push_generated(placed.record, layer);
                    layer
                }
            };
            self.parts[place.part].layers[usize::from(place.occurrence)] = Some(layer);
            layer
        };
        if placed.main != RecordId::NONE {
            let component = self.component(placed.main)?;
            self.layers[layer.0].component = self.layer_at(component);
        }
        let is_instance = self.is_instance(placed.record);
        let content = placed.flags.contains(OccurrenceFlags::SLOT) || (in_content && !is_instance);
        let container = if is_instance { Some(layer) } else { container };
        let mut children = Vec::new();
        for child in self.children(place) {
            children.push(self.create(building, child, Some(layer), container, content)?);
        }
        children.extend(self.generated(layer));
        self.layers[layer.0].children = children;
        Ok(layer)
    }

    fn push_part(&mut self, expansion: Expansion<'d>) -> Place {
        self.parts.push(Part {
            layers: vec![None; expansion.occurrences.len()],
            expansion,
        });
        Place {
            part: self.parts.len() - 1,
            occurrence: OccurrenceId(0),
        }
    }

    fn expand(&mut self, record: RecordId) -> Result<Place, Error> {
        let guid = self.document.index.records[record].guid;
        let expansion = self.document.expand_record(guid);
        Ok(self.push_part(expansion.ok_or(Error::Unmatched)?))
    }

    fn occurrence(&self, place: Place) -> Occurrence {
        self.parts[place.part].expansion.occurrences[place.occurrence]
    }

    /// The occurrences at and below a place, from its `from`th on.
    fn below(&self, root: Place, from: usize) -> impl Iterator<Item = Place> + use<> {
        let end = usize::from(self.occurrence(root).end);
        (usize::from(root.occurrence) + from..end).map(move |at| Place {
            occurrence: OccurrenceId::from(at),
            ..root
        })
    }

    fn children(&self, place: Place) -> Vec<Place> {
        let mut children = Vec::new();
        let mut at = self.occurrence(place).first_child;
        while at != OccurrenceId::NONE {
            let child = Place {
                occurrence: at,
                ..place
            };
            children.push(child);
            at = self.occurrence(child).next_sibling;
        }
        children
    }

    /// Each child of `target` with the child of `source` that places the same record. The two
    /// mostly hold the same children in the same order, so a search starts where the last ended.
    fn pairs(&self, target: Place, source: Place) -> Vec<(Place, Option<Place>)> {
        let sources = self.children(source);
        let mut next = 0;
        self.children(target)
            .into_iter()
            .map(|child| {
                let record = self.occurrence(child).record;
                let found = (next..sources.len())
                    .chain(0..next)
                    .find(|&at| self.occurrence(sources[at]).record == record);
                if let Some(at) = found {
                    next = at + 1;
                }
                (child, found.map(|at| sources[at]))
            })
            .collect()
    }

    /// The content frame a slot shows.
    fn slot_content(&self, slot: Place) -> Option<RecordId> {
        let slots = &self.parts[slot.part].expansion.slots;
        slots.get(&slot.occurrence).copied()
    }

    fn layer_at(&self, place: Place) -> Option<LayerId> {
        self.parts[place.part].layers[usize::from(place.occurrence)]
    }

    /// Where a component was built.
    fn component(&self, record: RecordId) -> Result<Place, Error> {
        self.components
            .get(&record)
            .copied()
            .ok_or(Error::Unmatched)
    }

    fn record_of(&self, source: Source) -> RecordId {
        match source {
            Source::Record(record) | Source::Generated(record, _) => record,
            Source::Placed(place) => self.occurrence(place).record,
        }
    }

    fn is_symbol(&self, record: RecordId) -> bool {
        self.document.index.records[record].ty == self.document.index.ids.symbol
    }

    fn is_instance(&self, record: RecordId) -> bool {
        self.document.index.records[record].ty == self.document.index.ids.instance
    }

    /// Whether a record is kept beside the layers rather than being one: motion, or a variable.
    fn is_apart(&self, record: RecordId) -> bool {
        let ids = &self.document.index.ids;
        let ty = self.document.index.records[record].ty;
        self.types.is_motion(ty) || ty == ids.variable || ty == ids.variable_set
    }
}
