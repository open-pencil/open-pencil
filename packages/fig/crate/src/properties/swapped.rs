//! Which fields a swapped instance's record leaves to the component swapped in
//! (`packages/fig/src/instance-overrides/occurrence/swapped.ts`).

use std::rc::Rc;

use super::{Records, SCALED_FIELDS, maps, styles};
use crate::expand::{FieldFilter, Layer, Source};
use crate::index::RecordId;
use crate::model::{NodeChange, NodeField, NodeValue, VariableField};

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

impl Records<'_> {
    /// The fields a swapped instance's record layer leaves to the replacement (`unedited`),
    /// compared once per record.
    pub(super) fn swapped_unedited(&self, layer: &Layer) -> crate::Result<Rc<[NodeField]>> {
        let Source::Record(record) = layer.source else {
            return Ok(Rc::default());
        };
        if !layer.only.contains(FieldFilter::REPLACED_COPIES) {
            return Ok(Rc::default());
        }
        if let Some(found) = self.unedited.borrow().get(&record) {
            return Ok(Rc::clone(found));
        }
        let fields: Rc<[NodeField]> = self.compare_swapped(record)?.into();
        let kept = Rc::clone(&fields);
        self.unedited.borrow_mut().insert(record, kept);
        Ok(fields)
    }

    fn compare_swapped(&self, record: RecordId) -> crate::Result<Vec<NodeField>> {
        let index = &self.document().index;
        let Some(original) = index.find(index.records[record].component) else {
            return Ok(Vec::new());
        };
        let (prepared, prepared_original) = (self.prepared(record)?, self.prepared(original)?);
        let mut fields = match (&prepared, &prepared_original) {
            (Some(own), Some(original)) => unedited(own, original),
            _ => Vec::new(),
        };
        // Preparing drops a reference to a deleted style, so references compare as saved.
        let own = self.entry(Source::Record(record))?;
        let original = self.entry(Source::Record(original))?;
        let reference = |node: &NodeChange, field: NodeField| {
            node.values().find(|value| value.field() == field).cloned()
        };
        let saved_reference = |node: &Option<Rc<NodeChange>>, field| {
            node.as_deref().and_then(|node| reference(node, field))
        };
        for &field in styles::REFERENCES {
            let saved = saved_reference(&own, field);
            if saved.is_some()
                && saved == saved_reference(&original, field)
                && !fields.contains(&field)
            {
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
        if index.records[record].scale != 1.0 {
            fields.retain(|field| !SCALED_FIELDS.contains(field));
        }
        Ok(fields)
    }
}
