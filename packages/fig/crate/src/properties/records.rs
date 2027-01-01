//! A document's records, overrides, and saved derived data as expansions read them, each decoded
//! once for the whole document: a component's are layered onto every instance of it, on every
//! page and in every other component.

use std::cell::RefCell;
use std::collections::HashMap;
use std::rc::Rc;

use serde::Deserialize;

use super::geometry::Placed;
use super::{Properties, component_properties, keeps, references, styles};
use crate::expand::{Expansion, FieldFilter, Layer, Source};
use crate::index::{NO_GUID, RecordFlags, RecordId};
use crate::kiwi::{Span, from_message, from_message_where};
use crate::model::{
    ComponentPropAssignment, ComponentPropDef, GUID, NodeChange, NodeField, StyleId,
};
use crate::{Document, Error};

/// The fields preparing a record writes besides its style references and a text style's fields:
/// what the other styles it names give it, the bindings a deleted text style leaves it, and
/// property references from its map.
const PREPARED_FIELDS: &[NodeField] = &[
    NodeField::FillPaints,
    NodeField::StrokePaints,
    NodeField::Effects,
    NodeField::LayoutGrids,
    NodeField::ParameterConsumptionMap,
    NodeField::ComponentPropRefs,
];

/// A record's component property assignments, read on their own.
#[derive(Deserialize, Default)]
#[serde(default)]
struct Assignments {
    #[serde(rename = "componentPropAssignments")]
    list: Option<Vec<ComponentPropAssignment>>,
}

/// A record's component property definitions, read on their own.
#[derive(Deserialize, Default)]
#[serde(default)]
struct Definitions {
    #[serde(rename = "componentPropDefs")]
    list: Option<Vec<ComponentPropDef>>,
}

/// The fields an entry gives a layer, and the fields it clears below it.
type LayerFields = (NodeChange, styles::Cleared);

/// A record's name, read on its own.
#[derive(Deserialize, Default)]
#[serde(default)]
struct Named {
    name: Option<String>,
}

/// What a document's records hold, kept once read. Every expansion read through one of these
/// shares it, so one is meant to serve everything a host reads of the document.
pub struct Records<'a> {
    document: &'a Document,
    /// The model's field for each field of the file's `NodeChange`, by position.
    node_fields: Vec<Option<NodeField>>,
    /// Whole records prepared as the reader prepares them.
    prepared: RefCell<HashMap<RecordId, Rc<NodeChange>>>,
    /// Records being prepared, so a style reached again while it is prepared names nothing.
    preparing: RefCell<Vec<RecordId>>,
    /// The fields each entry gives the layers that apply it, with the fields it clears below
    /// it, by entry and filter.
    layer_fields: RefCell<HashMap<(Source, FieldFilter), Rc<LayerFields>>>,
    /// The fields each swapped instance leaves to its replacement, by record.
    pub(super) unedited: RefCell<HashMap<RecordId, Rc<[NodeField]>>>,
    /// Property definitions completed from those of the records above, by record.
    definitions: RefCell<HashMap<RecordId, Rc<[ComponentPropDef]>>>,
    /// Entries decoded whole, by source.
    entries: RefCell<HashMap<Source, Rc<NodeChange>>>,
    /// What placing layers reads of each entry, by source.
    placed: RefCell<HashMap<Source, Placed>>,
}

impl<'a> Records<'a> {
    /// Made by `Document::records`.
    pub(crate) fn new(document: &'a Document) -> Self {
        let definition = &document.schema.definitions[document.index.ids.node_change];
        let fields = definition.fields.iter();
        Self {
            document,
            node_fields: fields
                .map(|field| NodeField::from_name(&field.name))
                .collect(),
            prepared: RefCell::default(),
            preparing: RefCell::default(),
            layer_fields: RefCell::default(),
            unedited: RefCell::default(),
            definitions: RefCell::default(),
            entries: RefCell::default(),
            placed: RefCell::default(),
        }
    }

    #[must_use]
    pub fn document(&self) -> &'a Document {
        self.document
    }

    /// The field values of an expanded page's occurrences.
    pub fn properties<'e>(&'e self, expansion: &'e Expansion<'e>) -> crate::Result<Properties<'e>> {
        // Records are found by position, which only this document's expansions share.
        if !core::ptr::eq(expansion.index(), &raw const self.document.index) {
            return Err(Error::NoOccurrence);
        }
        Properties::new(self, expansion)
    }

    /// What placing layers reads of an entry, or `None` for a layer whose values are not an
    /// entry's.
    pub(super) fn placed(&self, source: Source) -> crate::Result<Option<Placed>> {
        if let Some(found) = self.placed.borrow().get(&source) {
            return Ok(Some(found.clone()));
        }
        let Some(span) = self.span(source)? else {
            return Ok(None);
        };
        let placed: Placed = self.decode(span)?;
        self.placed.borrow_mut().insert(source, placed.clone());
        Ok(Some(placed))
    }

    /// A record's name.
    pub(super) fn name(&self, record: RecordId) -> crate::Result<Option<String>> {
        let named: Named = self.decode(self.document.index.records[record].span)?;
        Ok(named.name)
    }

    /// An entry's bytes, or `None` for a layer whose values are not an entry's. A source names an
    /// entry by its position in this document; one past its records, overrides, or derived data
    /// is an error.
    pub(super) fn span(&self, source: Source) -> crate::Result<Option<Span>> {
        let index = &self.document.index;
        let found = match source {
            Source::Record(record) | Source::DefaultName(Some(record)) => {
                index.records.get(record).map(|record| record.span)
            }
            Source::Override(at) => index.overrides.get(at as usize).map(|entry| entry.span),
            Source::Derived(at) => index.derived.get(at as usize).map(|entry| entry.span),
            _ => return Ok(None),
        };
        found.map(Some).ok_or(Error::NoOccurrence)
    }

    /// Decodes the `NodeChange` at `span` into `T`, which reads only the fields it names.
    fn decode<T: Deserialize<'a>>(&self, span: Span) -> crate::Result<T> {
        from_message(
            &self.document.schema,
            &self.document.message,
            span.start as usize,
            self.document.index.ids.node_change,
        )
        .map_err(|_| Error::Message)
    }

    /// The fields of the `NodeChange` at `span` a layer applies, prepared, the rest skipped in the
    /// bytes. Its style references are read too, since the record the reader layers takes their
    /// values before the layer picks its fields; `cleared` gets the fields it clears below it.
    pub(super) fn layer_fields(
        &self,
        span: Span,
        layer: &Layer,
        cleared: &mut styles::Cleared,
    ) -> crate::Result<NodeChange> {
        let key = (layer.source, layer.only);
        if let Some(found) = self.layer_fields.borrow().get(&key) {
            cleared.clone_from(&found.1);
            return Ok(found.0.clone());
        }
        let fields = self.read_layer_fields(span, layer, cleared)?;
        self.layer_fields
            .borrow_mut()
            .insert(key, Rc::new((fields.clone(), cleared.clone())));
        Ok(fields)
    }

    fn read_layer_fields(
        &self,
        span: Span,
        layer: &Layer,
        cleared: &mut styles::Cleared,
    ) -> crate::Result<NodeChange> {
        let derived = matches!(layer.source, Source::Derived(_));
        let mut fields: NodeChange = from_message_where(
            &self.document.schema,
            &self.document.message,
            span.start as usize,
            self.document.index.ids.node_change,
            &|at| {
                self.node_fields[at].is_some_and(|field| {
                    keeps(layer, field) || (!derived && styles::REFERENCES.contains(&field))
                })
            },
        )
        .map_err(|_| Error::Message)?;
        self.prepare(&mut fields, derived, Some(cleared));
        // Only the fields preparing reads or writes can be ones the layer does not apply.
        let prepared = [
            styles::REFERENCES,
            styles::TEXT_STYLE_FIELDS,
            PREPARED_FIELDS,
        ];
        for &field in prepared.into_iter().flatten() {
            if !keeps(layer, field) {
                fields.clear(field);
            }
        }
        cleared.retain(|&field| keeps(layer, field));
        let unedited = self.swapped_unedited(layer)?;
        for &field in unedited.iter() {
            fields.clear(field);
        }
        cleared.retain(|field| !unedited.contains(field));
        Ok(fields)
    }

    /// A record whole.
    pub(super) fn record(&self, record: RecordId) -> crate::Result<NodeChange> {
        self.decode(self.document.index.records[record].span)
    }

    /// Readies an entry's fields as the reader readies a record: property records normalized,
    /// library references resolved, and, outside saved derived data, the fields of the styles it
    /// names. A layer's entry passes `cleared` for the fields it clears below it.
    fn prepare(
        &self,
        entry: &mut NodeChange,
        derived: bool,
        cleared: Option<&mut styles::Cleared>,
    ) {
        if !derived {
            component_properties::normalize(entry);
        }
        references::Resolver {
            assets: self.document.assets(),
            index: &self.document.index,
        }
        .resolve(entry);
        if !derived {
            styles::resolve(entry, &|reference| self.style(reference), cleared);
        }
    }

    /// A record whole and prepared as the reader prepares a record it reads, library references
    /// resolved, once per record; `None` while it is being prepared, as a style reached again
    /// through its own references.
    pub fn prepared(&self, record: RecordId) -> crate::Result<Option<Rc<NodeChange>>> {
        if let Some(found) = self.prepared.borrow().get(&record) {
            return Ok(Some(found.clone()));
        }
        if self.preparing.borrow().contains(&record) {
            return Ok(None);
        }
        self.preparing.borrow_mut().push(record);
        let read = self.record(record).map(|mut whole| {
            self.prepare(&mut whole, false, None);
            whole
        });
        self.preparing.borrow_mut().pop();
        let prepared = Rc::new(read?);
        self.prepared.borrow_mut().insert(record, prepared.clone());
        Ok(Some(prepared))
    }

    /// A record prepared, with its property definitions that name a parent definition completed
    /// from its ancestors'.
    pub fn completed(&self, record: RecordId) -> crate::Result<Option<Rc<NodeChange>>> {
        let prepared = self.prepared(record)?;
        let inherits = prepared.as_ref().is_some_and(|whole| {
            let definitions = whole.component_prop_defs().into_iter().flatten();
            definitions
                .into_iter()
                .any(|definition| definition.parent_prop_def_id.is_some())
        });
        if !inherits {
            return Ok(prepared);
        }
        let ancestors = self.ancestor_definitions(record)?;
        Ok(prepared.map(|mut whole| {
            if let Some(definitions) = Rc::make_mut(&mut whole).component_prop_defs_mut() {
                component_properties::inherit(definitions, &ancestors);
            }
            whole
        }))
    }

    /// The style a reference names, by its GUID or else its library key, prepared
    /// (`referencedStyle`). A style the file cannot decode names nothing, and neither does a
    /// record that is no style, which is never prepared: a chain of layers naming each other
    /// would otherwise nest a preparation per layer.
    pub(super) fn style(&self, reference: &StyleId) -> Option<Rc<NodeChange>> {
        let record = match &reference.guid {
            Some(guid) => self.document.index.find_guid(guid)?,
            None => self
                .document
                .assets()
                .style(reference.asset_ref.as_deref()?)?,
        };
        if !self.document.index.records[record]
            .flags
            .contains(RecordFlags::STYLE)
        {
            return None;
        }
        self.prepared(record).ok().flatten()
    }

    /// The assignments entries hold, leaving out those of slot content the file no longer has,
    /// which fall back to their component's content.
    pub(super) fn assignments(
        &self,
        sources: &[Source],
    ) -> crate::Result<Vec<ComponentPropAssignment>> {
        let mut assignments = Vec::new();
        for &source in sources {
            let Some(span) = self.span(source)? else {
                continue;
            };
            let found: Assignments = self.decode(span)?;
            assignments.extend(found.list.into_iter().flatten().filter(|assignment| {
                let content = assignment
                    .var_value
                    .as_ref()
                    .and_then(|typed| typed.value.as_ref())
                    .and_then(|value| value.slot_content_id_value.as_ref())
                    .and_then(|slot| slot.guid.as_ref())
                    .map(GUID::packed)
                    .filter(|&guid| guid != NO_GUID);
                content.is_none_or(|guid| self.document.index.find(guid).is_some())
            }));
        }
        Ok(assignments)
    }

    /// The completed property definitions of a record's ancestors, outermost first.
    pub(super) fn ancestor_definitions(
        &self,
        record: RecordId,
    ) -> crate::Result<Vec<Rc<[ComponentPropDef]>>> {
        let chain: Vec<RecordId> = self.document.index.ancestors(record).skip(1).collect();
        let mut completed: Vec<Rc<[ComponentPropDef]>> = Vec::with_capacity(chain.len());
        for &ancestor in chain.iter().rev() {
            let known = self.definitions.borrow().get(&ancestor).cloned();
            let definitions = match known {
                Some(known) => known,
                None => {
                    let found: Definitions =
                        self.decode(self.document.index.records[ancestor].span)?;
                    let mut definitions = found.list.unwrap_or_default();
                    component_properties::inherit(&mut definitions, &completed);
                    let definitions: Rc<[ComponentPropDef]> = definitions.into();
                    let kept = Rc::clone(&definitions);
                    self.definitions.borrow_mut().insert(ancestor, kept);
                    definitions
                }
            };
            completed.push(definitions);
        }
        Ok(completed)
    }

    /// The entry a layer applies, decoded whole: every field it holds, whichever the layer keeps.
    /// `None` for a layer whose values are not an entry's, such as bound values. A source must
    /// come from this document's steps (`span`). Each entry is decoded once.
    pub fn entry(&self, source: Source) -> crate::Result<Option<Rc<NodeChange>>> {
        if let Some(found) = self.entries.borrow().get(&source) {
            return Ok(Some(found.clone()));
        }
        let Some(span) = self.span(source)? else {
            return Ok(None);
        };
        let entry: Rc<NodeChange> = Rc::new(self.decode(span)?);
        self.entries.borrow_mut().insert(source, entry.clone());
        Ok(Some(entry))
    }
}
