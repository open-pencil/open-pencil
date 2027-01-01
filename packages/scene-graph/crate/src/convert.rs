//! A record's fields as the scene graph's layer holds them, following the reader's conversion
//! (`nodeChangeToProps` in `packages/fig/src/node-change/convert.ts`). It takes a record with its
//! instance layers combined, as `Properties::of` gives it, and leaves out what needs the layers
//! around it: `bind_page` then shows the values a page's bindings give it, and `tree` has its links.
//!
//! The conversion is being ported area by area: `NOT_CONVERTED` in
//! `packages/fig/tests/helpers/scene-graph-crate/layers.ts` lists the fields still missing.

mod bound_fields;
mod bound_values;
mod component;
mod depth;
mod effect;
mod export;
mod grid;
mod guides;
mod kind;
mod layout;
mod library;
mod outline;
mod paint;
mod path_text;
mod placement;
mod plugin_data;
mod relative_size;
mod shape;
mod slide;
mod status;
mod stroke;
mod text;
mod timeline;
mod vector;

pub use bound_fields::BoundFields;
pub use bound_values::bind_page;
pub use component::{
    Component, ComponentProperties, OwnContent, PropertyDefinition, PropertyField, PropertyKind,
    PropertyReference, SlotSettings, SymbolLink, VariantSpec,
};
pub use depth::{Depth, Origin, OriginAxis, OriginUnit, Scene3d, Transform3d, Turn, TurnFunction};
pub use effect::{Effect, Glass, Noise, Progressive, Texture};
pub use export::{ExportColorProfile, ExportFormat, ExportSetting, ExportSide, ExportSize};
pub use grid::{AutoTracks, CellAlign, Grid, ItemsPositioning, Track, TrackSizing};
pub use guides::{Guide, GuideAxis};
pub(crate) use kind::is_component_set;
pub use kind::{BooleanKind, Kind};
pub use layout::{
    AlignContent, AlignSelf, AxisSizing, CounterAlign, DerivedLayout, Layout, LayoutMode,
    LayoutPositioning, LayoutWrap, PrimaryAlign,
};
pub use library::{LibraryIdentity, LibrarySource};
pub use outline::{Outline, Winding};
pub use paint::{Fill, GradientStop, ImageFilters, ScaleMode, Shader};
pub use path_text::TextPathBox;
pub(crate) use path_text::saved_path_box;
pub use placement::Placement;
pub use plugin_data::{Direction, PluginEntry, RelaunchEntry};
pub(crate) use relative_size::MAX_LENGTH;
pub use relative_size::{Basis, RelativeSize};
pub use shape::{Arc, Constraint, Shape, ShapeWithText};
pub use slide::{Slide, Timing, Transition};
pub use stroke::{Stroke, Strokes};
pub use text::{
    FontFeature, FontVariation, Glyph, HyperlinkKind, HyperlinkTarget, Length, LengthUnit,
    ListType, Paragraph, StyleRun, Text, TextStyle, Truncation,
};
pub use timeline::Timeline;
pub use vector::{Network, Region, Segment, TextPath, Vector, Vertex};

use kurbo::Affine;
use open_pencil_fig::expand::OccurrenceId;
use open_pencil_fig::model::{BlendMode, LayoutGrid, MaskType, NodeChange, StyleType};
use open_pencil_fig::{Blobs, Properties};
use serde::Serialize;

pub use crate::records::Entries;
use crate::records::{finite, id_of, kiwi_name, style_id};
use crate::variables::Id;

/// A layer's fields by the scene graph's names, each at the value the scene graph gives a record
/// that leaves it out. A page keeps one per layer, so large values few layers have are boxed.
#[derive(Debug, Clone, PartialEq, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct Layer {
    /// What kind of layer the record makes.
    pub node_type: Kind,
    pub name: String,
    #[serde(flatten)]
    pub placement: Placement,
    #[serde(flatten)]
    pub depth: Depth,
    #[serde(flatten)]
    pub shape: Shape,
    #[serde(flatten)]
    pub layout: Layout,
    #[serde(flatten)]
    pub component: Component,
    #[serde(flatten)]
    pub bindings: BoundFields,
    pub status: Option<String>,
    pub relative_width: Option<RelativeSize>,
    pub relative_height: Option<RelativeSize>,
    pub timeline: Option<Timeline>,
    pub plugin_data: Vec<PluginEntry>,
    pub plugin_relaunch_data: Vec<RelaunchEntry>,
    pub library_source: Option<Box<LibrarySource>>,
    pub library_layer_id: Option<String>,
    #[serde(flatten)]
    pub shape_with_text: Option<ShapeWithText>,
    pub component_id: Option<Id>,
    /// The scale of the instances the layer is in, its own included, once it is shown in them.
    #[serde(skip_serializing_if = "Option::is_none")]
    pub component_scale: Option<f64>,
    pub derived_layout: Option<DerivedLayout>,
    pub export_settings: Vec<ExportSetting>,
    pub guides: Vec<Guide>,
    pub layout_grids: Vec<LayoutGrid>,
    pub slide: Option<Box<Slide>>,
    #[serde(flatten)]
    pub text: Text,
    #[serde(flatten)]
    pub vector: Vector,
    pub fills: Vec<Fill>,
    #[serde(flatten)]
    pub strokes: Strokes,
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

/// The layer an occurrence of a page makes, as `layer` gives it for its fields, with the outlines
/// it takes from a component drawn at the size it has.
///
/// # Errors
/// Where the occurrence's fields cannot be read.
pub fn occurrence_layer(
    properties: &Properties<'_>,
    occurrence: OccurrenceId,
    blobs: &Blobs<'_>,
) -> open_pencil_fig::Result<Option<Layer>> {
    let mut layer = layer(&*properties.of(occurrence)?, blobs);
    if let Some(layer) = &mut layer {
        let scale = properties.outline_scale(occurrence);
        let vector = &mut layer.vector;
        for (outlines, scale) in [
            (&mut vector.fill_geometry, scale.fill),
            (&mut vector.stroke_geometry, scale.stroke),
        ] {
            if scale != [1.0; 2] {
                for outline in outlines {
                    outline.place(Affine::scale_non_uniform(scale[0], scale[1]));
                }
            }
        }
    }
    Ok(layer)
}

/// The layer `record` makes, or `None` for a document or a variable, which are no layers.
pub fn layer(record: &NodeChange, blobs: &Blobs<'_>) -> Option<Layer> {
    let node_type = Kind::of(record)?;
    let shared_style_type = shared_style_type(record);
    let placement = Placement::of(record);
    let layout = Layout::of(record);
    let (relative_width, relative_height) = relative_size::relative_sizes(record);
    let shape = Shape::of(record);
    let vector = Vector::of(record, blobs);
    let strokes = Strokes::of(record, &shape, &vector);
    let mut layer = Layer {
        name: record
            .name()
            .cloned()
            .unwrap_or_else(|| kiwi_name(&node_type)),
        derived_layout: layout::derived_layout(record, &placement, &layout),
        bindings: BoundFields::of(record),
        status: status::status(record),
        relative_width,
        relative_height,
        timeline: timeline::timeline(record),
        plugin_data: plugin_data::entries(record),
        plugin_relaunch_data: plugin_data::relaunch_entries(record),
        library_source: library::library_source(record).map(Box::new),
        library_layer_id: library::library_layer_id(record),
        shape_with_text: ShapeWithText::of(record),
        component_id: record
            .symbol_data()
            .and_then(|symbol| symbol.symbol_id.as_ref())
            .map(id_of),
        component_scale: None,
        export_settings: export::export_settings(record),
        guides: guides::guides(record),
        layout_grids: guides::layout_grids(record),
        slide: slide::slide(record).map(Box::new),
        placement,
        depth: Depth::of(record),
        shape,
        text: Text::of(record, blobs),
        vector,
        strokes,
        layout,
        component: Component::of(record, node_type),
        fills: paint::fills(paint::record_fill_paints(record)),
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
    };
    layer.fit_to_lettering(record, blobs);
    Some(layer)
}
