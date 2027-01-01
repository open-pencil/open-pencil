//! What kind of layer a record makes (`resolveNodeType`).

use open_pencil_fig::model::{
    BooleanOperation, ComponentPropType, NodeChange, NodeType, StackMode,
};
use serde::Serialize;

use super::plugin_data;

/// A scene graph node type a `.fig` record can make.
#[derive(Debug, Clone, Copy, PartialEq, Eq, Hash, Serialize)]
#[serde(rename_all = "SCREAMING_SNAKE_CASE")]
pub enum Kind {
    Canvas,
    Frame,
    Rectangle,
    RoundedRectangle,
    Ellipse,
    Text,
    Line,
    Star,
    Polygon,
    Vector,
    BooleanOperation,
    Group,
    Section,
    Component,
    ComponentSet,
    Instance,
    Connector,
    ShapeWithText,
    Sticky,
    Slide,
    SlideRow,
    SlideGrid,
    CodeComponent,
    Spec,
    /// A code component's frame, holding the layers built from what it rendered.
    ComponentRender,
}

impl Kind {
    /// The kind `record` makes, or `None` for a document or a variable.
    pub(crate) fn of(record: &NodeChange) -> Option<Self> {
        let kind = Self::named(record.r#type())?;
        let marked = plugin_data::text(record, "nodeType");
        if marked == Some("COMPONENT_SET") || (kind == Self::Frame && defines_variants(record)) {
            return Some(Self::ComponentSet);
        }
        // OpenPencil's own kinds Figma has no record for (`GENERATED_FRAMES_WRITTEN_AS_FRAMES`).
        if kind == Self::Frame {
            match marked {
                Some("SPEC") => return Some(Self::Spec),
                Some("COMPONENT_RENDER") => return Some(Self::ComponentRender),
                _ => {}
            }
        }
        if kind == Self::Frame && is_stored_group(record) {
            return Some(Self::Group);
        }
        Some(kind)
    }

    /// The kind a record's type names; a type the scene graph does not model, such as a Figma code
    /// layer, is a rectangle.
    fn named(ty: Option<&NodeType>) -> Option<Self> {
        Some(match ty {
            Some(NodeType::Document | NodeType::Variable) => return None,
            Some(NodeType::Canvas) => Self::Canvas,
            Some(NodeType::Frame) => Self::Frame,
            Some(NodeType::RoundedRectangle) => Self::RoundedRectangle,
            Some(NodeType::Ellipse) => Self::Ellipse,
            // Text on a path is a text with a path for rendering and editing.
            Some(NodeType::Text | NodeType::TextPath) => Self::Text,
            Some(NodeType::Line) => Self::Line,
            Some(NodeType::Star) => Self::Star,
            Some(NodeType::RegularPolygon) => Self::Polygon,
            Some(NodeType::Vector) => Self::Vector,
            Some(NodeType::BooleanOperation) => Self::BooleanOperation,
            Some(NodeType::Group) => Self::Group,
            Some(NodeType::Section) => Self::Section,
            Some(NodeType::Symbol) => Self::Component,
            Some(NodeType::Instance) => Self::Instance,
            Some(NodeType::Connector) => Self::Connector,
            Some(NodeType::ShapeWithText) => Self::ShapeWithText,
            Some(NodeType::Sticky) => Self::Sticky,
            Some(NodeType::Slide) => Self::Slide,
            Some(NodeType::SlideRow) => Self::SlideRow,
            Some(NodeType::SlideGrid) => Self::SlideGrid,
            Some(NodeType::CodeComponent) => Self::CodeComponent,
            _ => Self::Rectangle,
        })
    }
}

/// Whether a record is a component set (`isComponentSetRecord`).
pub(crate) fn is_component_set(record: &NodeChange) -> bool {
    defines_variants(record) || plugin_data::text(record, "nodeType") == Some("COMPONENT_SET")
}

/// Figma saves a component set as a frame that defines a variant property.
fn defines_variants(record: &NodeChange) -> bool {
    record.component_prop_defs().is_some_and(|definitions| {
        definitions
            .iter()
            .any(|definition| definition.r#type == Some(ComponentPropType::Variant))
    })
}

/// Figma saves a plain group as a frame that resizes to fit; a hugging auto-layout frame has a
/// stack mode.
fn is_stored_group(record: &NodeChange) -> bool {
    record.resize_to_fit() == Some(true)
        && matches!(record.stack_mode(), None | Some(StackMode::None))
}

/// How a boolean group combines its layers.
#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize)]
#[serde(rename_all = "SCREAMING_SNAKE_CASE")]
pub enum BooleanKind {
    Union,
    Subtract,
    Intersect,
    Exclude,
}

pub(super) fn boolean_operation(record: &NodeChange) -> Option<BooleanKind> {
    if record.r#type() != Some(&NodeType::BooleanOperation) {
        return None;
    }
    Some(match record.boolean_operation() {
        Some(BooleanOperation::Subtract) => BooleanKind::Subtract,
        Some(BooleanOperation::Intersect) => BooleanKind::Intersect,
        Some(BooleanOperation::Xor) => BooleanKind::Exclude,
        _ => BooleanKind::Union,
    })
}
