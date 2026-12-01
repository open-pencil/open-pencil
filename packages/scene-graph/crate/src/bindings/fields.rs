//! The layer fields a variable can set, by the names the scene graph and Kiwi give them
//! (`VARIABLE_BINDING_FIELDS` in `packages/fig/src/node-change/variable/bindings.ts`, and
//! `packages/scene-graph/src/variables/fields.ts`).

use serde::Serialize;

/// A layer field a variable binds, by its scene graph name.
#[derive(Debug, Clone, Copy, PartialEq, Eq, Hash, PartialOrd, Ord, Serialize)]
#[serde(rename_all = "camelCase")]
pub enum Field {
    CornerRadius,
    TopLeftRadius,
    TopRightRadius,
    BottomLeftRadius,
    BottomRightRadius,
    StrokeWeight,
    BorderTopWeight,
    BorderBottomWeight,
    BorderLeftWeight,
    BorderRightWeight,
    ItemSpacing,
    PaddingLeft,
    PaddingTop,
    PaddingRight,
    PaddingBottom,
    CounterAxisSpacing,
    GridRowGap,
    GridColumnGap,
    Text,
    Visible,
    Opacity,
    Width,
    Height,
    MinWidth,
    MaxWidth,
    MinHeight,
    MaxHeight,
    X,
    Y,
    Rotation,
    FontSize,
    LetterSpacing,
    LineHeight,
    FontFamily,
    /// A text style's weight, which its `FONT_STYLE` entry binds to a number variable.
    FontWeight,
}

/// Each field with the `VariableField` a record binds it by.
const KIWI_FIELDS: [(Field, &str); 34] = [
    (Field::CornerRadius, "CORNER_RADIUS"),
    (Field::TopLeftRadius, "RECTANGLE_TOP_LEFT_CORNER_RADIUS"),
    (Field::TopRightRadius, "RECTANGLE_TOP_RIGHT_CORNER_RADIUS"),
    (
        Field::BottomLeftRadius,
        "RECTANGLE_BOTTOM_LEFT_CORNER_RADIUS",
    ),
    (
        Field::BottomRightRadius,
        "RECTANGLE_BOTTOM_RIGHT_CORNER_RADIUS",
    ),
    (Field::StrokeWeight, "STROKE_WEIGHT"),
    (Field::BorderTopWeight, "BORDER_TOP_WEIGHT"),
    (Field::BorderBottomWeight, "BORDER_BOTTOM_WEIGHT"),
    (Field::BorderLeftWeight, "BORDER_LEFT_WEIGHT"),
    (Field::BorderRightWeight, "BORDER_RIGHT_WEIGHT"),
    (Field::ItemSpacing, "STACK_SPACING"),
    (Field::PaddingLeft, "STACK_PADDING_LEFT"),
    (Field::PaddingTop, "STACK_PADDING_TOP"),
    (Field::PaddingRight, "STACK_PADDING_RIGHT"),
    (Field::PaddingBottom, "STACK_PADDING_BOTTOM"),
    (Field::CounterAxisSpacing, "STACK_COUNTER_SPACING"),
    (Field::GridRowGap, "GRID_ROW_GAP"),
    (Field::GridColumnGap, "GRID_COLUMN_GAP"),
    (Field::Text, "TEXT_DATA"),
    (Field::Visible, "VISIBLE"),
    (Field::Opacity, "OPACITY"),
    (Field::Width, "WIDTH"),
    (Field::Height, "HEIGHT"),
    (Field::MinWidth, "MIN_WIDTH"),
    (Field::MaxWidth, "MAX_WIDTH"),
    (Field::MinHeight, "MIN_HEIGHT"),
    (Field::MaxHeight, "MAX_HEIGHT"),
    (Field::X, "X_POSITION"),
    (Field::Y, "Y_POSITION"),
    (Field::Rotation, "ROTATION"),
    (Field::FontSize, "FONT_SIZE"),
    (Field::LetterSpacing, "LETTER_SPACING"),
    (Field::LineHeight, "LINE_HEIGHT"),
    (Field::FontFamily, "FONT_FAMILY"),
];

impl Field {
    /// The field a record's `VariableField` binds, by its Kiwi name.
    pub fn from_kiwi(name: &str) -> Option<Self> {
        KIWI_FIELDS
            .iter()
            .find(|(_, kiwi)| *kiwi == name)
            .map(|(field, _)| *field)
    }

    /// A field a bound number sets (`NUMERIC_FIELDS`); text, visibility, and the font family
    /// take other values.
    pub fn is_numeric(self) -> bool {
        !matches!(self, Self::Text | Self::Visible | Self::FontFamily)
    }

    /// A length a text style scales with the instance its text is in (`isTextStyleLength`).
    pub fn is_text_style_length(self) -> bool {
        matches!(
            self,
            Self::FontSize | Self::LineHeight | Self::LetterSpacing
        )
    }

    /// A text length, which a bound number sets in pixels (`TEXT_LENGTH_FIELDS`).
    pub fn is_text_length(self) -> bool {
        matches!(self, Self::LineHeight | Self::LetterSpacing)
    }
}

/// The paint list a paint binding names.
#[derive(Debug, Clone, Copy, PartialEq, Eq, Hash, PartialOrd, Ord, Serialize)]
#[serde(rename_all = "camelCase")]
pub enum PaintList {
    Fills,
    Strokes,
}

/// A property of an effect a variable binds: every shadow property, and a blur's radius.
#[derive(Debug, Clone, Copy, PartialEq, Eq, Hash, PartialOrd, Ord)]
pub enum EffectProperty {
    Color,
    Radius,
    Spread,
    OffsetX,
    OffsetY,
}

impl EffectProperty {
    pub const ALL: [Self; 5] = [
        Self::Color,
        Self::Radius,
        Self::Spread,
        Self::OffsetX,
        Self::OffsetY,
    ];

    fn name(self) -> &'static str {
        match self {
            Self::Color => "color",
            Self::Radius => "radius",
            Self::Spread => "spread",
            Self::OffsetX => "offsetX",
            Self::OffsetY => "offsetY",
        }
    }
}

/// What a binding sets: a layer field, the color of one of its paints, or a property of one of
/// its effects, by its index among the effects the scene graph models.
#[derive(Debug, Clone, Copy, PartialEq, Eq, Hash, PartialOrd, Ord)]
pub enum Target {
    Field(Field),
    Paint {
        list: PaintList,
        index: usize,
    },
    Effect {
        index: usize,
        property: EffectProperty,
    },
}

impl Target {
    /// The scene graph's key for the binding: the field's name, or `fills/0/color`.
    pub fn key(self) -> String {
        match self {
            Self::Field(field) => serde_json::to_value(field)
                .ok()
                .and_then(|name| name.as_str().map(str::to_owned))
                .unwrap_or_default(),
            Self::Paint { list, index } => {
                let list = match list {
                    PaintList::Fills => "fills",
                    PaintList::Strokes => "strokes",
                };
                format!("{list}/{index}/color")
            }
            Self::Effect { index, property } => format!("effects/{index}/{}", property.name()),
        }
    }
}
