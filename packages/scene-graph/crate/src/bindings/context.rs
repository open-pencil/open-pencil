//! What every binding pass looks up about a layer: the layers above it, the mode it is in for a
//! collection, what its variables resolve to there, which fields instances override on it, and
//! whether Figma's saved size for it still holds.

use std::cell::RefCell;
use std::collections::{HashMap, HashSet};
use std::rc::Rc;

use open_pencil_fig::Document;
use open_pencil_fig::expand::OccurrenceId;
use open_pencil_fig::index::RecordId;
use open_pencil_fig::model::NodeChange;
use open_pencil_fig::properties::Properties;

use super::fields::PaintList;
use super::layers::{Layer, Overridden};
use super::read::consumption_entries;
use crate::records::modes_set;
use crate::variables::{Id, Literal, Memo, Variables};

pub(super) struct Context<'a> {
    pub(super) document: &'a Document,
    pub(super) variables: &'a Variables,
    /// Records prepared whole, which the fig crate keeps once each.
    properties: &'a Properties<'a>,
    /// The collections bound under each record, and the modes each is laid out in, found as a
    /// saved size is asked about.
    under: RefCell<HashMap<RecordId, Rc<HashSet<Id>>>>,
    laid_out: RefCell<HashMap<RecordId, Rc<HashMap<Id, Id>>>>,
    pub(super) layers: Vec<Layer>,
}

impl<'a> Context<'a> {
    pub(super) fn new(
        document: &'a Document,
        variables: &'a Variables,
        properties: &'a Properties<'a>,
        layers: Vec<Layer>,
    ) -> Self {
        Self {
            document,
            variables,
            properties,
            under: RefCell::default(),
            laid_out: RefCell::default(),
            layers,
        }
    }
    pub(super) fn layer(&self, occurrence: OccurrenceId) -> &Layer {
        &self.layers[usize::from(occurrence)]
    }

    /// The layer and each layer above it, nearest first.
    pub(super) fn ancestry(
        &self,
        occurrence: OccurrenceId,
    ) -> impl Iterator<Item = OccurrenceId> + '_ {
        let mut current = occurrence;
        core::iter::from_fn(move || {
            if current == OccurrenceId::NONE {
                return None;
            }
            let at = current;
            current = self.layer(at).parent;
            Some(at)
        })
    }

    /// The mode a layer is in for a collection: the nearest mode set on it or above it, else
    /// the collection's default (`getNodeVariableModeId`).
    pub(super) fn mode(&self, occurrence: OccurrenceId, collection: &str) -> String {
        self.ancestry(occurrence)
            .find_map(|at| {
                self.layer(at)
                    .modes
                    .iter()
                    .find(|(set, mode)| set == collection && self.variables.holds_mode(set, mode))
                    .map(|(_, mode)| mode.clone())
            })
            .unwrap_or_else(|| self.variables.default_mode(collection).to_owned())
    }

    /// A variable's value in the modes a layer is in (`resolveVariableForNode`).
    pub(super) fn resolve_for(&self, occurrence: OccurrenceId, variable: &str) -> Option<Literal> {
        let mode_for = |collection: &str| self.mode(occurrence, collection);
        self.variables
            .resolve_in(variable, &mode_for, &mut Memo::new())
    }

    /// Whether the nearest instance at or above a layer overrides one of its fields.
    pub(super) fn overridden_in_instance(
        &self,
        occurrence: OccurrenceId,
        field: Overridden,
    ) -> bool {
        self.ancestry(occurrence)
            .find(|&at| self.layer(at).instance)
            .is_some_and(|instance| {
                self.layer(occurrence)
                    .overrides
                    .contains(&(instance, field))
            })
    }

    /// Whether a layer is an instance, or a layer an instance copies from its component, with
    /// a paint list no instance at or above it overrides (`copiesComponentPaints`).
    pub(super) fn copies_component_paints(
        &self,
        occurrence: OccurrenceId,
        list: PaintList,
    ) -> bool {
        let mut copied = false;
        for at in self.ancestry(occurrence) {
            if !self.layer(at).instance {
                continue;
            }
            copied = true;
            if self
                .layer(occurrence)
                .overrides
                .contains(&(at, Overridden::Paints(list)))
            {
                return false;
            }
        }
        copied
    }

    /// A record whole, its library references resolved as the reader resolves them.
    pub(super) fn record(&self, id: RecordId) -> Rc<NodeChange> {
        self.properties
            .prepared(id)
            .ok()
            .flatten()
            .unwrap_or_default()
    }

    /// The modes a record is in where the document lays it out: those set above it, then its
    /// own, or an instance's component's where it sets none (`modesInDocument`).
    pub(super) fn laid_out_modes(&self, id: RecordId) -> Rc<HashMap<Id, Id>> {
        if let Some(known) = self.laid_out.borrow().get(&id) {
            return Rc::clone(known);
        }
        let index = &self.document.index;
        let record = self.record(id);
        let mut modes = index
            .find(index.records[id].parent)
            .map(|parent| (*self.laid_out_modes(parent)).clone())
            .unwrap_or_default();
        let component = (index.records[id].ty == index.ids.instance)
            .then(|| index.find(index.records[id].component))
            .flatten()
            .map(|component| self.record(component));
        let own = modes_set(&record).or_else(|| component.as_deref().and_then(modes_set));
        modes.extend(own.into_iter().flatten());
        let modes = Rc::new(modes);
        self.laid_out.borrow_mut().insert(id, Rc::clone(&modes));
        modes
    }

    /// The collections whose modes decide the variables bound under a record: by it, its
    /// layers, and the components it shows, through aliases (`createBoundCollections`).
    pub(super) fn collections_under(&self, id: RecordId) -> Rc<HashSet<Id>> {
        if let Some(known) = self.under.borrow().get(&id) {
            return Rc::clone(known);
        }
        // A component that shows itself bounds the walk.
        self.under.borrow_mut().insert(id, Rc::default());
        let index = &self.document.index;
        let record = self.record(id);
        let mut variables = Vec::new();
        variables_bound_by(self.variables, &record, &mut variables);
        let mut collections: HashSet<Id> = variables
            .iter()
            .flat_map(|variable| self.variables.collections_resolving(variable))
            .collect();
        let used = record
            .symbol_data()
            .into_iter()
            .flat_map(|data| {
                data.symbol_id.iter().chain(
                    data.symbol_overrides
                        .iter()
                        .flatten()
                        .filter_map(|entry| entry.overridden_symbol_id()),
                )
            })
            .filter_map(|guid| index.find_guid(guid));
        for layer in index.children(id).iter().copied().chain(used) {
            collections.extend(self.collections_under(layer).iter().cloned());
        }
        let collections = Rc::new(collections);
        self.under.borrow_mut().insert(id, Rc::clone(&collections));
        collections
    }

    /// Whether a width and height Figma saved for a layer stay: those of saved derived data, and
    /// an instance's own, unless the modes it is placed in give a collection bound under it
    /// another mode than the modes the document lays it out in (`differsFromDocument`).
    pub(super) fn saved_size(&self, occurrence: OccurrenceId) -> bool {
        let layer = self.layer(occurrence);
        if layer.derived_size {
            return true;
        }
        if !layer.instance || layer.record.size().is_none() {
            return false;
        }
        let mut placed: HashMap<Id, Id> = HashMap::new();
        for at in self.ancestry(occurrence) {
            for (collection, mode) in &self.layer(at).modes {
                placed
                    .entry(collection.clone())
                    .or_insert_with(|| mode.clone());
            }
        }
        let laid_out = self.laid_out_modes(layer.source);
        let bound = self.collections_under(layer.source);
        let swapped_in = layer
            .expands
            .map(|component| self.collections_under(component));
        let mode_in = |modes: &HashMap<Id, Id>, collection: &str| {
            modes
                .get(collection)
                .cloned()
                .unwrap_or_else(|| self.variables.default_mode(collection).to_owned())
        };
        let differs = placed.keys().chain(laid_out.keys()).any(|collection| {
            (bound.contains(collection)
                || swapped_in
                    .as_ref()
                    .is_some_and(|swapped| swapped.contains(collection)))
                && mode_in(&placed, collection) != mode_in(&laid_out, collection)
        });
        !differs
    }
}

/// The variables a record's consumption maps name, its text ranges' and its overrides' too
/// (`variablesBoundBy`).
fn variables_bound_by(variables: &Variables, record: &NodeChange, found: &mut Vec<Id>) {
    fn visit(
        variables: &Variables,
        data: &open_pencil_fig::model::VariableData,
        found: &mut Vec<Id>,
    ) {
        let Some(value) = data.value.as_deref() else {
            return;
        };
        if let Some(id) = value
            .alias
            .as_deref()
            .and_then(|alias| variables.reference(alias))
        {
            found.push(id);
        }
        for argument in value
            .expression_value
            .as_ref()
            .and_then(|expression| expression.expression_arguments.as_ref())
            .into_iter()
            .flatten()
        {
            visit(variables, argument, found);
        }
    }
    for entry in consumption_entries(record) {
        if let Some(data) = entry.variable_data.as_deref() {
            visit(variables, data, found);
        }
    }
    for range in record
        .text_data()
        .and_then(|text| text.style_override_table.as_ref())
        .into_iter()
        .flatten()
    {
        variables_bound_by(variables, range, found);
    }
    for entry in record
        .symbol_data()
        .and_then(|data| data.symbol_overrides.as_ref())
        .into_iter()
        .flatten()
    {
        variables_bound_by(variables, entry, found);
    }
}
