//! The record types a tree reads by name, by their values in the file's schema.

use open_pencil_fig::Schema;
use serde::Serialize;

use crate::convert::Kind;

/// A layer a `FigJam` object is drawn with, which the file keeps on the object's own record
/// (`packages/fig/src/node-change/generated/`).
#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize)]
pub enum Generated {
    StickyBody,
    StickyAuthor,
    ShapeLabel,
    ConnectorLine,
    ConnectorLabelBackground,
    ConnectorLabel,
}

impl Generated {
    pub fn kind(self) -> Kind {
        match self {
            Self::StickyBody | Self::StickyAuthor | Self::ShapeLabel | Self::ConnectorLabel => {
                Kind::Text
            }
            Self::ConnectorLine => Kind::Vector,
            Self::ConnectorLabelBackground => Kind::Rectangle,
        }
    }
}

pub(super) struct Types {
    /// Motion, read into the layers it animates.
    motion: [Option<u32>; 3],
    sticky: Option<u32>,
    shape_with_text: Option<u32>,
    connector: Option<u32>,
}

impl Types {
    pub(super) fn of(schema: &Schema) -> Self {
        let types = schema.definition("NodeType");
        let named = |name| schema.enum_value(types, name);
        Self {
            motion: ["KEYFRAME_TRACK", "KEYFRAME", "ANIMATION_PRESET_INSTANCE"].map(named),
            sticky: named("STICKY"),
            shape_with_text: named("SHAPE_WITH_TEXT"),
            connector: named("CONNECTOR"),
        }
    }

    pub(super) fn is_motion(&self, ty: u32) -> bool {
        self.motion.contains(&Some(ty))
    }

    /// The layers an object of this type is drawn with, in drawing order.
    pub(super) fn generated(&self, ty: u32) -> &'static [Generated] {
        let ty = Some(ty);
        if ty == self.sticky {
            &[Generated::StickyBody, Generated::StickyAuthor]
        } else if ty == self.shape_with_text {
            &[Generated::ShapeLabel]
        } else if ty == self.connector {
            &[
                Generated::ConnectorLine,
                Generated::ConnectorLabelBackground,
                Generated::ConnectorLabel,
            ]
        } else {
            &[]
        }
    }
}
