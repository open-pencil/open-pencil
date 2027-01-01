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
mod component_properties;
mod geometry;
mod interactions;
mod maps;
mod records;
mod references;
mod replay;
mod scale;
mod styles;
mod swapped;

pub(crate) use references::Assets;
use std::cell::RefCell;
use std::rc::Rc;

use typed_index_collections::TiVec;

use crate::Error;
use crate::expand::{Expansion, FieldFilter, Layer, OccurrenceId, Source, Step};
use crate::index::{Index, NO_GUID};
use crate::model::{GUID, Matrix, NodeChange, NodeField, SymbolData, Vector};
pub use claims::Claim;
pub use geometry::{Geometry, OutlineScale};
pub use records::Records;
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

/// The field values of one expanded page.
pub struct Properties<'a> {
    records: &'a Records<'a>,
    expansion: &'a Expansion<'a>,
    /// Where each occurrence's layers start in `layers`; one past the end for the last.
    layer_start: Vec<u32>,
    /// Step indices of layers, grouped by target, each group in application order.
    layers: Vec<u32>,
    /// Step indices of scales, grouped by owner as `layers` is.
    scale_start: Vec<u32>,
    scales: Vec<u32>,
    geometry: TiVec<OccurrenceId, Geometry>,
    /// Each occurrence's fields, once read.
    occurrences: RefCell<TiVec<OccurrenceId, Option<Rc<NodeChange>>>>,
}

impl<'a> Properties<'a> {
    fn new(records: &'a Records<'a>, expansion: &'a Expansion<'a>) -> crate::Result<Self> {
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
            records,
            expansion,
            layer_start,
            layers,
            scale_start,
            scales,
            geometry: TiVec::new(),
            occurrences: RefCell::new(vec![None; count].into()),
        };
        properties.geometry = properties.replay_geometry()?;
        Ok(properties)
    }

    fn index(&self) -> &'a Index {
        &self.records.document().index
    }

    /// The records the layers are read from.
    #[must_use]
    pub fn records(&self) -> &'a Records<'a> {
        self.records
    }

    #[must_use]
    pub fn expansion(&self) -> &'a Expansion<'a> {
        self.expansion
    }

    /// The steps that put a layer on an occurrence, by position.
    fn layers_of(&self, occurrence: OccurrenceId) -> &[u32] {
        let at = usize::from(occurrence);
        &self.layers[self.layer_start[at] as usize..self.layer_start[at + 1] as usize]
    }

    /// The steps one occurrence's fields come from, in the order they happened: its layers, and
    /// the scales of the instances it is inside, but for content an instance placed itself.
    pub fn steps(&self, occurrence: OccurrenceId) -> crate::Result<Vec<Step>> {
        let expansion = self.expansion;
        if occurrence >= expansion.occurrences.next_key() {
            return Err(Error::NoOccurrence);
        }
        let mut steps = self.layers_of(occurrence).to_vec();
        for owner in expansion.ancestors(occurrence).map(usize::from) {
            let scales = self.scale_start[owner] as usize..self.scale_start[owner + 1] as usize;
            let applied = self.scales[scales].iter().copied();
            steps.extend(applied.filter(|&step| expansion.scales(step as usize, occurrence)));
        }
        steps.sort_unstable();
        Ok(steps
            .into_iter()
            .map(|step| expansion.steps[step as usize])
            .collect())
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
