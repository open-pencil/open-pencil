//! Styles as the reader applies them: a record takes the fields of the styles it names
//! (`node-change/style/refs.ts`), a layer whose style was deleted shows detached
//! (`detachDeletedStyles` in `document/read.ts`), and a claim on a text gives way to the text
//! style it inherits (`instance-overrides/style/inherited-text.ts`).

use std::rc::Rc;

use super::maps;
use crate::model::{
    LeadingTrim, NodeChange, NodeField, NodeType, StyleId, StyleType, TextCase, TextDecoration,
    VariableDataMap, VariableField,
};

/// A prepared style record by the reference that names it, or `None` where the file has none.
pub type Lookup<'l> = dyn Fn(&StyleId) -> Option<Rc<NodeChange>> + 'l;

/// The fields a text style gives a layer (`TEXT_STYLE_FIELDS`).
pub const TEXT_STYLE_FIELDS: &[NodeField] = &[
    NodeField::FontSize,
    NodeField::FontName,
    NodeField::LineHeight,
    NodeField::LetterSpacing,
    NodeField::TextDecoration,
    NodeField::TextCase,
    NodeField::ParagraphSpacing,
    NodeField::ParagraphIndent,
    NodeField::ListSpacing,
    NodeField::LeadingTrim,
];

/// The variable fields that bind each text style field (`BINDINGS_OF_FIELD`).
fn bindings_of(field: NodeField) -> &'static [VariableField] {
    match field {
        NodeField::FontSize => &[VariableField::FontSize],
        NodeField::FontName => &[VariableField::FontFamily, VariableField::FontStyle],
        NodeField::LineHeight => &[VariableField::LineHeight],
        NodeField::LetterSpacing => &[VariableField::LetterSpacing],
        NodeField::ParagraphSpacing => &[VariableField::ParagraphSpacing],
        NodeField::ParagraphIndent => &[VariableField::ParagraphIndent],
        _ => &[],
    }
}

/// Sets a field to what a text style record leaves out, as Figma omits a field at its default;
/// `false` for a field without one.
fn set_style_default(node: &mut NodeChange, field: NodeField) -> bool {
    match field {
        NodeField::TextDecoration => node.set_text_decoration(Some(TextDecoration::None)),
        NodeField::LeadingTrim => node.set_leading_trim(Some(LeadingTrim::None)),
        NodeField::TextCase => node.set_text_case(Some(TextCase::Original)),
        NodeField::ParagraphSpacing => node.set_paragraph_spacing(Some(0.0)),
        NodeField::ParagraphIndent => node.set_paragraph_indent(Some(0.0)),
        NodeField::ListSpacing => node.set_list_spacing(Some(0.0)),
        _ => return false,
    }
    true
}

fn has_style_default(field: NodeField) -> bool {
    set_style_default(&mut NodeChange::default(), field)
}

/// A style of the kind a reference needs.
fn styled(style: Option<Rc<NodeChange>>, kind: &StyleType) -> Option<Rc<NodeChange>> {
    style.filter(|style| style.style_type() == Some(kind))
}

/// A text style, as `createTextStyleLookup` finds one.
fn text_style(style: Option<Rc<NodeChange>>) -> Option<Rc<NodeChange>> {
    styled(style, &StyleType::Text).filter(|style| style.r#type() == Some(&NodeType::Text))
}

/// The style a record's reference names.
fn named(reference: Option<&StyleId>, lookup: &Lookup) -> Option<Rc<NodeChange>> {
    reference.and_then(lookup)
}

/// Fields an entry sets to nothing, which clear the ones below it as a TypeScript record's
/// `undefined` does; inside a record they are left out instead.
pub type Cleared = Vec<NodeField>;

/// Leaves a field out of a record, or out of the layers below too when the record is a layer's.
fn clear(node: &mut NodeChange, field: NodeField, cleared: Option<&mut Cleared>) {
    node.clear(field);
    if let Some(cleared) = cleared {
        cleared.push(field);
    }
}

/// Gives a record the fields of the styles it names (`applyStyleRefsToFields`), and the default of
/// each text style field its text style leaves out.
fn apply(node: &mut NodeChange, lookup: &Lookup) {
    if let Some(fill) = styled(named(node.style_id_for_fill(), lookup), &StyleType::Fill)
        && let Some(paints) = fill.fill_paints()
    {
        node.set_fill_paints(Some(paints.clone()));
    }
    let stroke = named(node.style_id_for_stroke_fill(), lookup);
    if let Some(stroke) = styled(stroke, &StyleType::Fill)
        && let Some(paints) = stroke.fill_paints()
    {
        node.set_stroke_paints(Some(paints.clone()));
    }
    let effect = named(node.style_id_for_effect(), lookup);
    if let Some(effect) = styled(effect, &StyleType::Effect)
        && let Some(effects) = effect.effects()
    {
        node.set_effects(Some(effects.clone()));
    }
    if let Some(grid) = styled(named(node.style_id_for_grid(), lookup), &StyleType::Grid)
        && let Some(grids) = grid.layout_grids()
    {
        node.set_layout_grids(Some(grids.clone()));
    }
    if let Some(style) = text_style(named(node.style_id_for_text(), lookup)) {
        for &field in TEXT_STYLE_FIELDS {
            if style.has(field) {
                node.copy_from(&style, field);
            } else {
                set_style_default(node, field);
            }
        }
    }
}

/// The fields a record names a style in (`STYLE_REFERENCE_FIELDS`).
pub const REFERENCES: &[NodeField] = &[
    NodeField::StyleIdForFill,
    NodeField::StyleIdForStrokeFill,
    NodeField::StyleIdForText,
    NodeField::StyleIdForEffect,
    NodeField::StyleIdForGrid,
];

/// The style a record names in one of `REFERENCES`.
pub fn reference(node: &NodeChange, field: NodeField) -> Option<&StyleId> {
    match field {
        NodeField::StyleIdForFill => node.style_id_for_fill(),
        NodeField::StyleIdForStrokeFill => node.style_id_for_stroke_fill(),
        NodeField::StyleIdForText => node.style_id_for_text(),
        NodeField::StyleIdForEffect => node.style_id_for_effect(),
        NodeField::StyleIdForGrid => node.style_id_for_grid(),
        _ => None,
    }
}

/// Detaches a record from the styles it names that Figma deleted: it keeps the values they gave
/// it, and a text the variables its style bound, without the reference (`detachDeletedStyles`).
fn detach(node: &mut NodeChange, lookup: &Lookup, mut cleared: Option<&mut Cleared>) {
    for &field in REFERENCES {
        let Some(style) = named(reference(node, field), lookup) else {
            continue;
        };
        if style.is_soft_deleted() != Some(true) {
            continue;
        }
        // Paints and effects carry their variables in the values they copied; text fields do not.
        if field == NodeField::StyleIdForText
            && let Some(map) = maps::merge_consumption(node, &style)
        {
            node.set_parameter_consumption_map(Some(map));
        }
        clear(node, field, cleared.as_deref_mut());
    }
}

/// Gives a record, its text's ranges (their fill style only), its vector's regions, and its
/// overrides the fields of the styles they name, and detaches them from deleted styles
/// (`resolveStyleFields` in `document/read.ts`). A style's own record keeps its fields: Figma
/// ignores the style references it carries. `cleared` collects what a layer's own fields clear.
pub fn resolve(node: &mut NodeChange, lookup: &Lookup, cleared: Option<&mut Cleared>) {
    if node.style_type().is_some() {
        return;
    }
    apply(node, lookup);
    let ranges = node
        .text_data_mut()
        .and_then(|text| text.style_override_table.as_mut());
    for range in ranges.into_iter().flatten() {
        let fill = named(range.style_id_for_fill(), lookup);
        if let Some(fill) = styled(fill, &StyleType::Fill)
            && let Some(paints) = fill.fill_paints()
        {
            range.set_fill_paints(Some(paints.clone()));
        }
    }
    let regions = node
        .vector_data_mut()
        .and_then(|vector| vector.style_override_table.as_mut());
    for region in regions.into_iter().flatten() {
        apply(region, lookup);
    }
    detach(node, lookup, cleared);
    let ranges = node
        .text_data_mut()
        .and_then(|text| text.style_override_table.as_mut());
    for range in ranges.into_iter().flatten() {
        detach(range, lookup, None);
    }
    let regions = node
        .vector_data_mut()
        .and_then(|vector| vector.style_override_table.as_mut());
    for region in regions.into_iter().flatten() {
        detach(region, lookup, None);
    }
    let overrides = node
        .symbol_data_mut()
        .and_then(|data| data.symbol_overrides.as_mut());
    for entry in overrides.into_iter().flatten() {
        resolve(entry, lookup, None);
    }
}

/// The variable fields a record's bindings bind.
fn bound_fields(node: &NodeChange) -> Vec<&VariableField> {
    maps::consumption(node)
        .into_iter()
        .filter_map(maps::field_of)
        .collect()
}

fn binds(bound: &[&VariableField], field: NodeField) -> bool {
    bindings_of(field)
        .iter()
        .any(|binding| bound.contains(&binding))
}

/// A record's variable map, by its accessors.
type Map = (
    fn(&mut NodeChange) -> Option<&mut VariableDataMap>,
    fn(&mut NodeChange, Option<VariableDataMap>),
);

/// Removes the bindings of `fields` from a record's maps, and a map left with none.
fn drop_bindings(holder: &mut NodeChange, fields: &[VariableField]) {
    let maps: [Map; 2] = [
        (
            NodeChange::variable_consumption_map_mut,
            NodeChange::set_variable_consumption_map,
        ),
        (
            NodeChange::parameter_consumption_map_mut,
            NodeChange::set_parameter_consumption_map,
        ),
    ];
    for (map, set) in maps {
        let Some(current) = map(holder) else {
            continue;
        };
        let mut entries = current.entries.take().unwrap_or_default();
        entries.retain(|entry| maps::field_of(entry).is_none_or(|field| !fields.contains(field)));
        if entries.is_empty() {
            set(holder, None);
        } else {
            current.entries = Some(entries);
        }
    }
}

/// Figma draws an inherited text style's values and bindings over those a claim saves beside it.
/// A claim touching a text style field the layer's style sets gives that field, and its bindings,
/// back to the style (`yieldToInheritedTextStyle`). `cleared` holds the fields the claim clears.
pub fn yield_to_text_style(
    props: &mut NodeChange,
    claim: &mut NodeChange,
    cleared: &mut Cleared,
    lookup: &Lookup,
) {
    let claims = |claim: &NodeChange, cleared: &Cleared, field: NodeField| {
        claim.has(field) || cleared.contains(&field)
    };
    if claims(claim, cleared, NodeField::StyleIdForText) {
        return;
    }
    let claim_bound = bound_fields(claim);
    let touched: Vec<NodeField> = TEXT_STYLE_FIELDS
        .iter()
        .copied()
        .filter(|&field| claims(claim, cleared, field) || binds(&claim_bound, field))
        .collect();
    if touched.is_empty() {
        return;
    }
    let Some(style) = text_style(named(props.style_id_for_text(), lookup)) else {
        return;
    };
    let style_bound = bound_fields(&style);
    let yielded: Vec<NodeField> = touched
        .into_iter()
        .filter(|&field| style.has(field) || has_style_default(field) || binds(&style_bound, field))
        .collect();
    for &field in &yielded {
        claim.clear(field);
        cleared.retain(|&other| other != field);
        if style.has(field) {
            props.copy_from(&style, field);
        } else {
            set_style_default(props, field);
        }
    }
    let bindings: Vec<VariableField> = yielded
        .iter()
        .flat_map(|&field| bindings_of(field))
        .cloned()
        .collect();
    drop_bindings(claim, &bindings);
    // The layer takes the style's bindings of those fields in place of its own.
    let adopted: Vec<_> = maps::consumption(&style)
        .into_iter()
        .filter(|entry| maps::field_of(entry).is_some_and(|field| bindings.contains(field)))
        .cloned()
        .collect();
    drop_bindings(props, &bindings);
    if adopted.is_empty() {
        return;
    }
    let mut entries = props
        .parameter_consumption_map()
        .and_then(|map| map.entries.clone())
        .unwrap_or_default();
    entries.extend(adopted);
    props.set_parameter_consumption_map(Some(VariableDataMap {
        entries: Some(entries),
    }));
}
