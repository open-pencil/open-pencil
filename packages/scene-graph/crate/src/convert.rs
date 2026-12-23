//! A record's fields as the scene graph's layer holds them, following the reader's conversion
//! (`nodeChangeToProps` in `packages/fig/src/node-change/convert.ts`). It takes a record with its
//! instance layers combined, as `Properties::of` gives it, and leaves out what needs the layers
//! around it, such as bound values and component links.
//!
//! The conversion is being ported area by area: `NOT_CONVERTED` in
//! `packages/fig/tests/helpers/scene-graph-crate/layers.ts` lists the fields still missing.

mod bindings;
mod component;
mod effect;
mod export;
mod guides;
mod kind;
mod layout;
mod paint;
mod placement;
mod plugin_data;
mod saved;
mod shape;
mod slide;
mod text;
mod vector;

pub use bindings::BoundFields;
pub use component::{
    Component, Entries, PropertyDefinition, PropertyField, PropertyKind, PropertyReference,
    SlotSettings, SymbolLink, VariantSpec,
};
pub use effect::{Effect, Glass, Noise, Progressive, Texture};
pub use export::{ExportColorProfile, ExportFormat, ExportSetting, ExportSide, ExportSize};
pub use guides::{Guide, GuideAxis};
pub use kind::{BooleanKind, Kind};
pub use layout::{
    AlignContent, AlignSelf, AxisSizing, CounterAlign, Layout, LayoutMode, LayoutPositioning,
    LayoutWrap, PrimaryAlign,
};
pub use paint::{Fill, GradientStop, ImageFilters, ScaleMode, Shader};
pub use placement::Placement;
pub use plugin_data::Direction;
pub use saved::{
    Basis, LibraryIdentity, LibrarySource, PluginEntry, RelativeSize, RelaunchEntry, Saved,
    Timeline,
};
pub use shape::{Arc, Constraint, Shape, ShapeWithText};
pub use slide::{Slide, Timing, Transition};
pub use text::{
    FontFeature, FontVariation, Glyph, HyperlinkKind, HyperlinkTarget, Length, LengthUnit,
    ListType, Paragraph, StyleRun, Text, TextStyle, Truncation,
};
pub use vector::{Network, Outline, Region, Segment, TextPath, Vector, Vertex, Winding};

use std::collections::HashMap;

use open_pencil_fig::Blobs;
use open_pencil_fig::model::{
    BlendMode, LayoutGrid, MaskType, NodeChange, StrokeAlign, StrokeCap, StrokeJoin, StyleId,
    StyleType,
};
use serde::Serialize;
use serde_with::skip_serializing_none;

use crate::records::{id_of, kiwi_name};
use crate::variables::Id;

/// A layer's fields by the scene graph's names, each at the value the scene graph gives a record
/// that leaves it out.
#[derive(Debug, Clone, PartialEq, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct Layer {
    /// What kind of layer the record makes.
    pub node_type: Kind,
    pub name: String,
    #[serde(flatten)]
    pub placement: Placement,
    #[serde(flatten)]
    pub shape: Shape,
    #[serde(flatten)]
    pub layout: Layout,
    #[serde(flatten)]
    pub component: Component,
    #[serde(flatten)]
    pub bindings: BoundFields,
    #[serde(flatten)]
    pub saved: Saved,
    #[serde(flatten)]
    pub shape_with_text: Option<ShapeWithText>,
    pub component_id: Option<Id>,
    pub derived_layout: Option<DerivedLayout>,
    pub export_settings: Vec<ExportSetting>,
    pub guides: Vec<Guide>,
    pub layout_grids: Vec<LayoutGrid>,
    pub slide: Option<Slide>,
    #[serde(flatten)]
    pub text: Text,
    #[serde(flatten)]
    pub vector: Vector,
    pub fills: Vec<Fill>,
    pub strokes: Vec<Stroke>,
    pub stroke_weight: f64,
    pub stroke_align: StrokeAlign,
    pub stroke_cap: StrokeCap,
    pub stroke_join: StrokeJoin,
    pub effects: Vec<Effect>,
    pub fill_style_id: Option<Id>,
    pub stroke_style_id: Option<Id>,
    pub text_style_id: Option<Id>,
    pub effect_style_id: Option<Id>,
    pub grid_style_id: Option<Id>,
    pub opacity: f64,
    pub visible: bool,
    pub locked: bool,
    pub internal_only: bool,
    /// Where a main component kept for its instances sat, outermost first.
    pub deleted_from: Vec<Id>,
    pub blend_mode: BlendMode,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub boolean_operation: Option<BooleanKind>,
    pub shared_style_type: Option<StyleType>,
    pub is_mask: bool,
    pub mask_type: String,
    pub mask_is_outline: bool,
    pub expanded: bool,
    pub auto_rename: bool,
    pub clips_content: bool,
}

/// The box Figma laid a layer out in; a container's says where too.
#[skip_serializing_none]
#[derive(Debug, Clone, PartialEq, Serialize)]
pub struct DerivedLayout {
    pub x: Option<f64>,
    pub y: Option<f64>,
    pub width: f64,
    pub height: f64,
}

/// The box of a painted container that hugs its layers, or of a text's lines.
fn derived_layout(
    record: &NodeChange,
    placement: &Placement,
    layout: &Layout,
) -> Option<DerivedLayout> {
    let painted = [record.fill_paints(), record.stroke_paints()]
        .into_iter()
        .flatten()
        .flatten()
        .any(|paint| paint.visible != Some(false));
    if painted && layout.hugs() {
        return Some(DerivedLayout {
            x: Some(placement.x),
            y: Some(placement.y),
            width: placement.width,
            height: placement.height,
        });
    }
    let lines = record.derived_text_data()?.layout_size.as_ref()?;
    Some(DerivedLayout {
        x: None,
        y: None,
        width: lines.x,
        height: lines.y,
    })
}

/// A stroke: a paint with the layer's stroke settings, which the scene graph keeps on each.
#[derive(Debug, Clone, PartialEq, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct Stroke {
    #[serde(flatten)]
    pub paint: Fill,
    pub weight: f64,
    pub align: StrokeAlign,
    pub cap: StrokeCap,
    pub join: StrokeJoin,
    pub dash_pattern: Vec<f64>,
}

/// A number the scene graph keeps: a saved NaN or infinity reads as a field left out, since one
/// would hide a whole page from the renderer's spatial index (`withFiniteNumbers`).
fn finite(value: Option<f64>) -> Option<f64> {
    value.filter(|value| value.is_finite())
}

/// A finite number, or 0 for any other and for a field left out.
fn finite_or_zero(value: Option<f64>) -> f64 {
    finite(value).unwrap_or(0.0)
}

/// The styles of an override table by id: of entries sharing one, the last.
fn styles_by_id(table: Option<&Vec<NodeChange>>) -> HashMap<u32, &NodeChange> {
    table
        .into_iter()
        .flatten()
        .filter_map(|style| Some((style.style_id()?, style)))
        .collect()
}

/// The kind of style a record holds, for the kinds the scene graph has.
fn shared_style_type(record: &NodeChange) -> Option<StyleType> {
    record
        .style_type()
        .filter(|ty| {
            matches!(
                ty,
                StyleType::Fill | StyleType::Text | StyleType::Effect | StyleType::Grid
            )
        })
        .cloned()
}

/// A style reference's id, or `None` for the unset GUID, which clears one.
fn style_id(style: Option<&StyleId>) -> Option<Id> {
    component::set_id(style?.guid.as_ref())
}

/// The layer `record` makes, or `None` for a document or a variable, which are no layers.
pub fn layer(record: &NodeChange, blobs: &Blobs<'_>) -> Option<Layer> {
    let node_type = Kind::of(record)?;
    let shared_style_type = shared_style_type(record);
    let placement = Placement::of(record);
    let layout = Layout::of(record);
    let shape = Shape::of(record);
    let vector = Vector::of(record, blobs);
    let stroke_weight = finite(record.stroke_weight()).unwrap_or(1.0);
    // Figma leaves out the centered default.
    let stroke_align = record
        .stroke_align()
        .filter(|align| matches!(align, StrokeAlign::Inside | StrokeAlign::Outside))
        .cloned()
        .unwrap_or(StrokeAlign::Center);
    let stroke_cap = record.stroke_cap().cloned().unwrap_or(StrokeCap::None);
    let stroke_join = record
        .stroke_join()
        .or_else(|| vector.vertex_join())
        .cloned()
        .unwrap_or(StrokeJoin::Miter);
    let strokes = paint::fills(record.stroke_paints())
        .into_iter()
        .map(|paint| Stroke {
            paint,
            weight: stroke_weight,
            align: stroke_align.clone(),
            cap: stroke_cap.clone(),
            join: stroke_join.clone(),
            dash_pattern: shape.dash_pattern.clone(),
        })
        .collect();
    Some(Layer {
        name: record
            .name()
            .cloned()
            .unwrap_or_else(|| kiwi_name(&node_type)),
        derived_layout: derived_layout(record, &placement, &layout),
        bindings: BoundFields::of(record),
        saved: Saved::of(record),
        shape_with_text: ShapeWithText::of(record),
        component_id: record
            .symbol_data()
            .and_then(|symbol| symbol.symbol_id.as_ref())
            .map(id_of),
        export_settings: export::export_settings(record),
        guides: guides::guides(record),
        layout_grids: guides::layout_grids(record),
        slide: slide::slide(record),
        placement,
        shape,
        text: Text::of(record, blobs),
        vector,
        strokes,
        layout,
        component: Component::of(record, node_type),
        fills: paint::fills(record.fill_paints()),
        stroke_weight,
        stroke_align,
        stroke_cap,
        stroke_join,
        effects: effect::effects(record.effects()),
        fill_style_id: style_id(record.style_id_for_fill()),
        stroke_style_id: style_id(record.style_id_for_stroke_fill()),
        text_style_id: style_id(record.style_id_for_text()),
        effect_style_id: style_id(record.style_id_for_effect()),
        grid_style_id: style_id(record.style_id_for_grid()),
        opacity: finite(record.opacity()).unwrap_or(1.0),
        visible: record.visible().unwrap_or(true),
        locked: record.locked().unwrap_or(false),
        internal_only: record.internal_only() == Some(true) || shared_style_type.is_some(),
        deleted_from: record
            .ancestor_path_before_deletion()
            .map(|path| path.iter().map(id_of).collect())
            .unwrap_or_default(),
        blend_mode: record
            .blend_mode()
            .cloned()
            .unwrap_or(BlendMode::PassThrough),
        boolean_operation: kind::boolean_operation(record),
        shared_style_type,
        is_mask: record.mask().unwrap_or(false),
        // A `.fig` file stores a vector mask as an outline.
        mask_type: match record.mask_type() {
            None => "ALPHA".to_owned(),
            Some(MaskType::Outline) => "VECTOR".to_owned(),
            Some(other) => kiwi_name(other),
        },
        mask_is_outline: record.mask_is_outline().unwrap_or(false),
        expanded: true,
        auto_rename: record.auto_rename().unwrap_or(true),
        clips_content: record.frame_mask_disabled() == Some(false)
            && record.resize_to_fit() != Some(true),
        node_type,
    })
}
