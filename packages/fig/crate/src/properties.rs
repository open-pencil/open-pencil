//! An expanded page's field values, following how the TypeScript reader builds an occurrence's
//! properties (`packages/fig/src/instance-overrides/occurrence/create.ts`, `occurrence/claims.ts`,
//! `scale/`, `resize.ts`, and `derived-symbol-data.ts`): the expansion's steps replayed in order,
//! each layer's fields over the ones before it, as typed [`NodeChange`] records. Each entry is
//! read as the reader prepares a record (`packages/fig/src/document/read.ts`): property records
//! normalized, library references resolved, and the fields of the styles it names copied in.
//!
//! Sizes and positions are replayed for the whole page at once, since an instance's resize
//! moves its layers by their own constraints and sizes. Every other field is replayed for one
//! occurrence when it is asked for.

#![expect(
    clippy::cast_possible_truncation,
    reason = "positions within an expansion, and a GUID's halves"
)]

mod claims;
mod cleared;
mod geometry;
mod interactions;
mod maps;
mod records;
mod references;
mod replay;
mod scale;
mod styles;

pub(crate) use references::Assets;
use std::cell::RefCell;
use std::collections::HashMap;
use std::rc::Rc;

use serde::Deserialize;
use typed_index_collections::TiVec;

use crate::Error;
use crate::expand::{Expansion, FieldFilter, Layer, OccurrenceId, Source, Step};
use crate::index::{Index, NO_GUID, RecordFlags, RecordId};
use crate::kiwi::{Schema, Span, from_message, from_message_where};
use crate::model::{
    ComponentPropAssignment, ComponentPropDef, GUID, Matrix, NodeChange, NodeField, NodeValue,
    StyleId, SymbolData, VariableField, Vector,
};
pub use claims::Claim;
pub use geometry::{Geometry, OutlineScale};
use replay::Replay;
use scale::scale;
pub use scale::{scaled_length, scaled_through};

/// A component's identity and how it sits in its parent, which an instance does not take from
/// it (`UNINHERITED_COMPONENT_FIELDS` in `instance-overrides/fields.ts`), nor what an instance
/// standing in for a component says about its own (`createOccurrence`).
const UNINHERITED: &[NodeField] = &[
    NodeField::SymbolData,
    NodeField::SymbolDataTag,
    NodeField::ComponentKey,
    NodeField::SourceLibraryKey,
    NodeField::PublishId,
    NodeField::PublishedVersion,
    NodeField::SharedSymbolVersion,
    NodeField::IsSymbolPublishable,
    NodeField::VariantPropSpecs,
    NodeField::ComponentPropDefs,
    NodeField::OverrideKey,
    NodeField::StackChildAlignSelf,
    NodeField::StackChildPrimaryGrow,
    NodeField::StackPositioning,
    NodeField::HorizontalConstraint,
    NodeField::VerticalConstraint,
    NodeField::GridColumnAnchor,
    NodeField::GridRowAnchor,
    NodeField::GridColumnSpan,
    NodeField::GridRowSpan,
    NodeField::GridChildHorizontalAlign,
    NodeField::GridChildVerticalAlign,
];

/// Every field a uniform scale touches, which an instance record keeps in placed space
/// (`SCALED_FIELDS` in `scale/layout.ts`).
const SCALED_FIELDS: &[NodeField] = &[
    NodeField::StackPadding,
    NodeField::StackSpacing,
    NodeField::StackCounterSpacing,
    NodeField::StackHorizontalPadding,
    NodeField::StackVerticalPadding,
    NodeField::StackPaddingRight,
    NodeField::StackPaddingBottom,
    NodeField::GridRowGap,
    NodeField::GridColumnGap,
    NodeField::GridColumnsSizing,
    NodeField::GridRowsSizing,
    NodeField::StrokeWeight,
    NodeField::CornerRadius,
    NodeField::RectangleTopLeftCornerRadius,
    NodeField::RectangleTopRightCornerRadius,
    NodeField::RectangleBottomLeftCornerRadius,
    NodeField::RectangleBottomRightCornerRadius,
    NodeField::FontSize,
    NodeField::LineHeight,
    NodeField::LetterSpacing,
    NodeField::ParagraphSpacing,
    NodeField::ParagraphIndent,
    NodeField::ListSpacing,
    NodeField::TextDecorationThickness,
    NodeField::TextUnderlineOffset,
    NodeField::TextData,
    NodeField::DerivedTextData,
    NodeField::MinSize,
    NodeField::MaxSize,
    NodeField::DashPattern,
    NodeField::Effects,
    NodeField::Size,
    NodeField::Transform,
];

/// The fields saved derived data sets (`applyDerivedEntry`).
const DERIVED_FIELDS: &[NodeField] = &[
    NodeField::DerivedTextData,
    NodeField::FontSize,
    NodeField::LineHeight,
    NodeField::LetterSpacing,
    NodeField::Size,
    NodeField::Transform,
    NodeField::FillGeometry,
    NodeField::StrokeGeometry,
    NodeField::VectorData,
];

/// An override entry's structural fields, which are not property values (`ownLayers`).
const STRUCTURAL_FIELDS: &[NodeField] = &[
    NodeField::GuidPath,
    NodeField::OverriddenSymbolId,
    NodeField::ComponentPropAssignments,
];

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

/// Fields that place a layer in its parent, which a swapped instance keeps whatever it shows
/// (`PLACEMENT_FIELDS` in `instance-overrides/occurrence/create.ts`).
const PLACEMENT_FIELDS: &[NodeField] = &[
    NodeField::Guid,
    NodeField::GuidTag,
    NodeField::ParentIndex,
    NodeField::Type,
    NodeField::Phase,
    NodeField::Name,
    NodeField::OverrideKey,
    NodeField::SymbolData,
    NodeField::SymbolDataTag,
    NodeField::Transform,
    NodeField::Size,
    NodeField::HorizontalConstraint,
    NodeField::HorizontalConstraintTag,
    NodeField::VerticalConstraint,
    NodeField::VerticalConstraintTag,
    NodeField::StackPositioning,
    NodeField::StackChildPrimaryGrow,
    NodeField::StackChildAlignSelf,
    NodeField::StackChildMarginTop,
    NodeField::StackChildMarginRight,
    NodeField::StackChildMarginBottom,
    NodeField::StackChildMarginLeft,
];

/// The fields a style reference gives a layer, beside the fill, which a swap drops with it
/// (`STYLE_VALUES` in `occurrence/swapped.ts`).
fn style_values(reference: NodeField) -> &'static [NodeField] {
    match reference {
        NodeField::StyleIdForStrokeFill => &[NodeField::StrokePaints],
        NodeField::StyleIdForEffect => &[NodeField::Effects],
        NodeField::StyleIdForGrid => &[NodeField::LayoutGrids],
        NodeField::StyleIdForText => styles::TEXT_STYLE_FIELDS,
        _ => &[],
    }
}

/// The record fields a variable binding gives a value, which the record saves as its fallback
/// (`BOUND_FIELDS` in `occurrence/swapped.ts`).
fn bound_fields(field: &VariableField) -> &'static [NodeField] {
    match field {
        VariableField::CornerRadius => &[NodeField::CornerRadius],
        VariableField::RectangleTopLeftCornerRadius => &[NodeField::RectangleTopLeftCornerRadius],
        VariableField::RectangleTopRightCornerRadius => &[NodeField::RectangleTopRightCornerRadius],
        VariableField::RectangleBottomLeftCornerRadius => {
            &[NodeField::RectangleBottomLeftCornerRadius]
        }
        VariableField::RectangleBottomRightCornerRadius => {
            &[NodeField::RectangleBottomRightCornerRadius]
        }
        VariableField::StrokeWeight => &[NodeField::StrokeWeight],
        VariableField::BorderTopWeight => &[NodeField::BorderTopWeight],
        VariableField::BorderBottomWeight => &[NodeField::BorderBottomWeight],
        VariableField::BorderLeftWeight => &[NodeField::BorderLeftWeight],
        VariableField::BorderRightWeight => &[NodeField::BorderRightWeight],
        VariableField::StackSpacing => &[NodeField::StackSpacing],
        VariableField::StackCounterSpacing => &[NodeField::StackCounterSpacing],
        VariableField::StackPaddingLeft => {
            &[NodeField::StackHorizontalPadding, NodeField::StackPadding]
        }
        VariableField::StackPaddingTop => {
            &[NodeField::StackVerticalPadding, NodeField::StackPadding]
        }
        VariableField::StackPaddingRight => &[NodeField::StackPaddingRight],
        VariableField::StackPaddingBottom => &[NodeField::StackPaddingBottom],
        VariableField::GridRowGap => &[NodeField::GridRowGap],
        VariableField::GridColumnGap => &[NodeField::GridColumnGap],
        VariableField::MinWidth | VariableField::MinHeight => &[NodeField::MinSize],
        VariableField::MaxWidth | VariableField::MaxHeight => &[NodeField::MaxSize],
        VariableField::Visible => &[NodeField::Visible],
        VariableField::Opacity => &[NodeField::Opacity],
        VariableField::TextData => &[NodeField::TextData],
        VariableField::FontFamily | VariableField::FontStyle => &[NodeField::FontName],
        VariableField::FontSize => &[NodeField::FontSize],
        VariableField::LetterSpacing => &[NodeField::LetterSpacing],
        VariableField::LineHeight => &[NodeField::LineHeight],
        VariableField::ParagraphSpacing => &[NodeField::ParagraphSpacing],
        VariableField::ParagraphIndent => &[NodeField::ParagraphIndent],
        _ => &[],
    }
}

/// The fields a swapped instance's record holds as its first component has them: they are no
/// edit, so the replacement shows its own value there, as in Figma.
fn unedited(own: &NodeChange, original: &NodeChange) -> Vec<NodeField> {
    let mut same: Vec<NodeField> = own
        .values()
        .filter(|value| {
            !PLACEMENT_FIELDS.contains(&value.field())
                && original.values().any(|other| other == *value)
        })
        .map(NodeValue::field)
        .collect();
    if own.visible().is_some() && own.visible() == original.visible() {
        same.push(NodeField::Visible);
    }
    if own.opacity().is_some() && own.opacity() == original.opacity() {
        same.push(NodeField::Opacity);
    }
    if own.stroke_weight().is_some() && own.stroke_weight() == original.stroke_weight() {
        same.push(NodeField::StrokeWeight);
    }
    if own.stroke_align().is_some() && own.stroke_align() == original.stroke_align() {
        same.push(NodeField::StrokeAlign);
    }
    if own.stroke_join().is_some() && own.stroke_join() == original.stroke_join() {
        same.push(NodeField::StrokeJoin);
    }
    same
}

/// Whether a layer applies a field of its entry: a replay of an instance's placed distances, size
/// or modes applies those alone, so the bindings its entry also holds are not applied again.
pub fn keeps(layer: &Layer, field: NodeField) -> bool {
    let only = layer.only;
    let kept = (!only.contains(FieldFilter::INHERITED) || !UNINHERITED.contains(&field))
        && (!only.contains(FieldFilter::REPLACED_COPIES)
            || !matches!(
                field,
                NodeField::FillPaints
                    | NodeField::StyleIdForFill
                    // The record lists the replaced component's interactions with its own, which
                    // its claims hold.
                    | NodeField::PrototypeInteractions
            ))
        && (!only.contains(FieldFilter::SCALED) || SCALED_FIELDS.contains(&field))
        && (!only.contains(FieldFilter::SIZE) || field == NodeField::Size)
        && (!only.contains(FieldFilter::MODES) || field == NodeField::VariableModeBySetMap);
    kept && match layer.source {
        Source::Override(_) => !STRUCTURAL_FIELDS.contains(&field),
        Source::Derived(_) => DERIVED_FIELDS.contains(&field),
        _ => true,
    }
}

/// A record's name, read on its own.
#[derive(Deserialize, Default)]
#[serde(default)]
struct Named {
    name: Option<String>,
}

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

/// The field values of one expanded page.
pub struct Properties<'a> {
    expansion: &'a Expansion<'a>,
    index: &'a Index,
    schema: &'a Schema,
    message: &'a [u8],
    /// Where each occurrence's layers start in `layers`; one past the end for the last.
    layer_start: Vec<u32>,
    /// Step indices of layers, grouped by target, each group in application order.
    layers: Vec<u32>,
    /// Step indices of scales, grouped by owner as `layers` is.
    scale_start: Vec<u32>,
    scales: Vec<u32>,
    geometry: TiVec<OccurrenceId, Geometry>,
    assets: &'a Assets,
    /// The model's field for each field of the file's `NodeChange`, by position.
    node_fields: Vec<Option<NodeField>>,
    /// Whole records prepared as the reader prepares them, by record: styles, and the records
    /// a claim clearing a style is completed from.
    prepared: RefCell<HashMap<RecordId, Rc<NodeChange>>>,
    /// Records being prepared, so a style reached again while it is prepared names nothing.
    preparing: RefCell<Vec<RecordId>>,
    /// The fields each entry gives the layers that apply it, with the fields it clears below
    /// it, by entry and filter: a component's records are layered onto every instance of it.
    layer_fields: RefCell<HashMap<(Source, FieldFilter), Rc<LayerFields>>>,
    /// Entries decoded whole, by source.
    entries: RefCell<HashMap<Source, Rc<NodeChange>>>,
    /// Each occurrence's fields, once read.
    occurrences: RefCell<TiVec<OccurrenceId, Option<Rc<NodeChange>>>>,
}

impl<'a> Properties<'a> {
    /// Made by `Document::properties`, which keeps the asset index this reads.
    pub(crate) fn new(
        expansion: &'a Expansion<'a>,
        index: &'a Index,
        schema: &'a Schema,
        message: &'a [u8],
        assets: &'a Assets,
    ) -> crate::Result<Self> {
        let count = expansion.occurrences.len();
        let group = |key: &dyn Fn(&Step) -> Option<OccurrenceId>| {
            let mut start = vec![0u32; count + 1];
            for step in &expansion.steps {
                if let Some(target) = key(step) {
                    start[usize::from(target) + 1] += 1;
                }
            }
            for at in 1..start.len() {
                start[at] += start[at - 1];
            }
            let mut next = start.clone();
            let mut grouped = vec![0u32; start[count] as usize];
            for (at, step) in expansion.steps.iter().enumerate() {
                if let Some(target) = key(step) {
                    let target = usize::from(target);
                    grouped[next[target] as usize] = at as u32;
                    next[target] += 1;
                }
            }
            (start, grouped)
        };
        let (layer_start, layers) = group(&|step| match step {
            Step::Layer(layer) => Some(layer.target),
            _ => None,
        });
        let (scale_start, scales) = group(&|step| match step {
            Step::Scale { owner, .. } => Some(*owner),
            _ => None,
        });
        let mut properties = Properties {
            expansion,
            index,
            schema,
            message,
            layer_start,
            layers,
            scale_start,
            scales,
            geometry: TiVec::new(),
            assets,
            node_fields: schema.definitions[index.ids.node_change]
                .fields
                .iter()
                .map(|field| NodeField::from_name(&field.name))
                .collect(),
            prepared: RefCell::new(HashMap::new()),
            preparing: RefCell::new(Vec::new()),
            layer_fields: RefCell::new(HashMap::new()),
            entries: RefCell::new(HashMap::new()),
            occurrences: RefCell::new(vec![None; count].into()),
        };
        properties.geometry = properties.replay_geometry()?;
        Ok(properties)
    }

    /// An entry's bytes, or `None` for a layer whose values are not an entry's. A source names an
    /// entry by its position in this document; one past its records, overrides, or derived data
    /// is an error.
    fn span(&self, source: Source) -> crate::Result<Option<Span>> {
        let index = self.index;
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
            self.schema,
            self.message,
            span.start as usize,
            self.index.ids.node_change,
        )
        .map_err(|_| Error::Message)
    }

    /// The fields of the `NodeChange` at `span` a layer applies, prepared, the rest skipped in the
    /// bytes. Its style references are read too, since the record the reader layers takes their
    /// values before the layer picks its fields; `cleared` gets the fields it clears below it.
    fn layer_fields(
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
            self.schema,
            self.message,
            span.start as usize,
            self.index.ids.node_change,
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
        for &field in &unedited {
            fields.clear(field);
        }
        cleared.retain(|field| !unedited.contains(field));
        Ok(fields)
    }

    /// The fields a swapped instance's record layer leaves to the replacement (`unedited`).
    fn swapped_unedited(&self, layer: &Layer) -> crate::Result<Vec<NodeField>> {
        let Source::Record(record) = layer.source else {
            return Ok(Vec::new());
        };
        if !layer.only.contains(FieldFilter::REPLACED_COPIES) {
            return Ok(Vec::new());
        }
        let Some(original) = self.index.find(self.index.records[record].component) else {
            return Ok(Vec::new());
        };
        let (prepared, prepared_original) = (self.prepared(record)?, self.prepared(original)?);
        let mut fields = match (&prepared, &prepared_original) {
            (Some(own), Some(original)) => unedited(own, original),
            _ => Vec::new(),
        };
        // Preparing drops a reference to a deleted style, so references compare as saved.
        let (own, original) = (self.record(record)?, self.record(original)?);
        let reference = |node: &NodeChange, field: NodeField| {
            node.values().find(|value| value.field() == field).cloned()
        };
        for &field in styles::REFERENCES {
            let saved = reference(&own, field);
            if saved.is_some() && saved == reference(&original, field) && !fields.contains(&field) {
                fields.push(field);
            }
        }
        if let Some(prepared) = prepared.as_deref() {
            // A style the record changed brings its values, whatever they equal; a deleted one
            // is detached, as the reader detaches it.
            for &field in styles::REFERENCES {
                if reference(prepared, field).is_some() && !fields.contains(&field) {
                    let values = style_values(field);
                    fields.retain(|field| !values.contains(field));
                }
            }
            // A binding the record keeps falls back to the value it saved.
            for entry in maps::own_consumption(prepared, prepared_original.as_deref()) {
                let bound = maps::field_of(&entry).map_or(&[][..], bound_fields);
                fields.retain(|field| !bound.contains(field));
            }
        }
        // A scaled record saves its lengths in placed units, not the component's.
        if f64::from(self.index.records[record].scale) != 1.0 {
            fields.retain(|field| !SCALED_FIELDS.contains(field));
        }
        Ok(fields)
    }

    /// A record whole.
    fn record(&self, record: RecordId) -> crate::Result<NodeChange> {
        self.decode(self.index.records[record].span)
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
            records::normalize(entry);
        }
        references::Resolver {
            assets: self.assets,
            index: self.index,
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
                records::inherit(definitions, &ancestors);
            }
            whole
        }))
    }

    /// The style a reference names, by its GUID or else its library key, prepared
    /// (`referencedStyle`). A style the file cannot decode names nothing, and neither does a
    /// record that is no style, which is never prepared: a chain of layers naming each other
    /// would otherwise nest a preparation per layer.
    fn style(&self, reference: &StyleId) -> Option<Rc<NodeChange>> {
        let record = match &reference.guid {
            Some(guid) => self.index.find_guid(guid)?,
            None => self.assets.style(reference.asset_ref.as_deref()?)?,
        };
        if !self.index.records[record]
            .flags
            .contains(RecordFlags::STYLE)
        {
            return None;
        }
        self.prepared(record).ok().flatten()
    }

    /// The assignments entries hold, leaving out those of slot content the file no longer has,
    /// which fall back to their component's content.
    fn assignments(&self, sources: &[Source]) -> crate::Result<Vec<ComponentPropAssignment>> {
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
                content.is_none_or(|guid| self.index.find(guid).is_some())
            }));
        }
        Ok(assignments)
    }

    /// The completed property definitions of a record's ancestors, nearest first.
    fn ancestor_definitions(&self, record: RecordId) -> crate::Result<Vec<Vec<ComponentPropDef>>> {
        let mut chain = Vec::new();
        let mut at = self.index.find(self.index.records[record].parent);
        // Records hold no parent cycles (`Error::ParentCycle`), so the chain ends.
        while let Some(ancestor) = at {
            chain.push(ancestor);
            at = self.index.find(self.index.records[ancestor].parent);
        }
        // Outermost first, so each is completed from the ones above it.
        let mut completed: Vec<Vec<ComponentPropDef>> = Vec::new();
        for &ancestor in chain.iter().rev() {
            let found: Definitions = self.decode(self.index.records[ancestor].span)?;
            let mut definitions = found.list.unwrap_or_default();
            let outer: Vec<Vec<ComponentPropDef>> = completed.iter().rev().cloned().collect();
            records::inherit(&mut definitions, &outer);
            completed.push(definitions);
        }
        completed.reverse();
        Ok(completed)
    }

    /// The steps one occurrence's fields come from, in the order they happened: its layers, and
    /// the scales of the instances it is inside, but for content an instance placed itself.
    pub fn steps(&self, occurrence: OccurrenceId) -> crate::Result<Vec<Step>> {
        let expansion = self.expansion;
        if occurrence >= expansion.occurrences.next_key() {
            return Err(Error::NoOccurrence);
        }
        let at = usize::from(occurrence);
        let mut steps: Vec<u32> =
            self.layers[self.layer_start[at] as usize..self.layer_start[at + 1] as usize].to_vec();
        let mut owner = occurrence;
        while owner != OccurrenceId::NONE {
            let o = usize::from(owner);
            let scales =
                &self.scales[self.scale_start[o] as usize..self.scale_start[o + 1] as usize];
            let applied = scales.iter().copied();
            steps.extend(applied.filter(|&step| expansion.scales(step as usize, occurrence)));
            owner = expansion.occurrences[owner].parent;
        }
        steps.sort_unstable();
        Ok(steps
            .into_iter()
            .map(|step| expansion.steps[step as usize])
            .collect())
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

    /// Every field of one occurrence, as the TypeScript reader's `properties`. It is read once;
    /// later calls share it.
    pub fn of(&self, occurrence: OccurrenceId) -> crate::Result<Rc<NodeChange>> {
        if let Some(Some(found)) = self.occurrences.borrow().get(occurrence) {
            return Ok(found.clone());
        }
        let fields = Rc::new(self.read(occurrence)?);
        self.occurrences.borrow_mut()[occurrence] = Some(fields.clone());
        Ok(fields)
    }

    /// How much larger than saved one occurrence draws the outlines it inherits.
    #[must_use]
    pub fn outline_scale(&self, occurrence: OccurrenceId) -> OutlineScale {
        self.geometry[occurrence].outline_scale
    }

    fn replay(&self, occurrence: OccurrenceId, replay: &mut Replay) -> crate::Result<()> {
        for step in self.steps(occurrence)? {
            match step {
                Step::Layer(layer) => replay.layer(self, layer)?,
                Step::Scale { factor, .. } => scale(&mut replay.props, factor),
                Step::Resize { .. } | Step::Fit { .. } => {}
            }
        }
        Ok(())
    }

    fn read(&self, occurrence: OccurrenceId) -> crate::Result<NodeChange> {
        let expansion = self.expansion;
        let mut replay = Replay::new();
        self.replay(occurrence, &mut replay)?;
        let mut props = replay.props;

        // Sizes and positions come from the page-wide replay.
        let geometry = self.geometry[occurrence];
        props.set_size(geometry.size.map(|[x, y]| Vector { x, y }));
        props.set_transform(
            geometry
                .transform
                .map(|[m00, m01, m02, m10, m11, m12]| Matrix {
                    m00,
                    m01,
                    m02,
                    m10,
                    m11,
                    m12,
                }),
        );
        // An instance names the component it finally expands, though the file may lack it.
        let guid = expansion.occurrences[occurrence].expands;
        if guid != NO_GUID {
            if props.symbol_data_mut().is_none() {
                props.set_symbol_data(Some(SymbolData::default()));
            }
            if let Some(data) = props.symbol_data_mut() {
                data.symbol_id = Some(GUID::unpacked(guid));
            }
        }
        Ok(props)
    }
}
