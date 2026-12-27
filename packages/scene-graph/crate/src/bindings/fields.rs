//! The layer fields a variable can set, by the names the scene graph and Kiwi give them
//! (`VARIABLE_BINDING_FIELDS` in `packages/fig/src/node-change/variable/bindings.ts`, and
//! `packages/scene-graph/src/variables/fields.ts`).

use open_pencil_fig::model::{NodeChange, Paint, VariableField};

/// A layer field a variable binds.
#[derive(Debug, Clone, Copy, PartialEq, Eq, Hash, PartialOrd, Ord)]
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
    /// The name of a face's style, or on a layer its weight, which only its text style shows.
    FontStyle,
    /// A text style's weight, which its `FONT_STYLE` entry binds to a number variable.
    FontWeight,
}

impl Field {
    /// The field a layer's `VariableField` binds. A text style tells a weight `FONT_STYLE` binds
    /// apart; a layer keeps it under its font style.
    pub fn from_kiwi(field: &VariableField) -> Option<Self> {
        Some(match field {
            VariableField::CornerRadius => Self::CornerRadius,
            VariableField::RectangleTopLeftCornerRadius => Self::TopLeftRadius,
            VariableField::RectangleTopRightCornerRadius => Self::TopRightRadius,
            VariableField::RectangleBottomLeftCornerRadius => Self::BottomLeftRadius,
            VariableField::RectangleBottomRightCornerRadius => Self::BottomRightRadius,
            VariableField::StrokeWeight => Self::StrokeWeight,
            VariableField::BorderTopWeight => Self::BorderTopWeight,
            VariableField::BorderBottomWeight => Self::BorderBottomWeight,
            VariableField::BorderLeftWeight => Self::BorderLeftWeight,
            VariableField::BorderRightWeight => Self::BorderRightWeight,
            VariableField::StackSpacing => Self::ItemSpacing,
            VariableField::StackPaddingLeft => Self::PaddingLeft,
            VariableField::StackPaddingTop => Self::PaddingTop,
            VariableField::StackPaddingRight => Self::PaddingRight,
            VariableField::StackPaddingBottom => Self::PaddingBottom,
            VariableField::StackCounterSpacing => Self::CounterAxisSpacing,
            VariableField::GridRowGap => Self::GridRowGap,
            VariableField::GridColumnGap => Self::GridColumnGap,
            VariableField::TextData => Self::Text,
            VariableField::Visible => Self::Visible,
            VariableField::Opacity => Self::Opacity,
            VariableField::Width => Self::Width,
            VariableField::Height => Self::Height,
            VariableField::MinWidth => Self::MinWidth,
            VariableField::MaxWidth => Self::MaxWidth,
            VariableField::MinHeight => Self::MinHeight,
            VariableField::MaxHeight => Self::MaxHeight,
            VariableField::XPosition => Self::X,
            VariableField::YPosition => Self::Y,
            VariableField::Rotation => Self::Rotation,
            VariableField::FontSize => Self::FontSize,
            VariableField::LetterSpacing => Self::LetterSpacing,
            VariableField::LineHeight => Self::LineHeight,
            VariableField::FontFamily => Self::FontFamily,
            VariableField::FontStyle => Self::FontStyle,
            _ => return None,
        })
    }

    /// The scene graph's name for the field.
    pub fn name(self) -> &'static str {
        match self {
            Self::CornerRadius => "cornerRadius",
            Self::TopLeftRadius => "topLeftRadius",
            Self::TopRightRadius => "topRightRadius",
            Self::BottomLeftRadius => "bottomLeftRadius",
            Self::BottomRightRadius => "bottomRightRadius",
            Self::StrokeWeight => "strokeWeight",
            Self::BorderTopWeight => "borderTopWeight",
            Self::BorderBottomWeight => "borderBottomWeight",
            Self::BorderLeftWeight => "borderLeftWeight",
            Self::BorderRightWeight => "borderRightWeight",
            Self::ItemSpacing => "itemSpacing",
            Self::PaddingLeft => "paddingLeft",
            Self::PaddingTop => "paddingTop",
            Self::PaddingRight => "paddingRight",
            Self::PaddingBottom => "paddingBottom",
            Self::CounterAxisSpacing => "counterAxisSpacing",
            Self::GridRowGap => "gridRowGap",
            Self::GridColumnGap => "gridColumnGap",
            Self::Text => "text",
            Self::Visible => "visible",
            Self::Opacity => "opacity",
            Self::Width => "width",
            Self::Height => "height",
            Self::MinWidth => "minWidth",
            Self::MaxWidth => "maxWidth",
            Self::MinHeight => "minHeight",
            Self::MaxHeight => "maxHeight",
            Self::X => "x",
            Self::Y => "y",
            Self::Rotation => "rotation",
            Self::FontSize => "fontSize",
            Self::LetterSpacing => "letterSpacing",
            Self::LineHeight => "lineHeight",
            Self::FontFamily => "fontFamily",
            Self::FontStyle => "fontStyle",
            Self::FontWeight => "fontWeight",
        }
    }

    /// Every field of a layer a bound number sets (`NUMERIC_FIELDS`).
    pub const NUMERIC: [Self; 31] = [
        Self::CornerRadius,
        Self::TopLeftRadius,
        Self::TopRightRadius,
        Self::BottomLeftRadius,
        Self::BottomRightRadius,
        Self::StrokeWeight,
        Self::BorderTopWeight,
        Self::BorderBottomWeight,
        Self::BorderLeftWeight,
        Self::BorderRightWeight,
        Self::ItemSpacing,
        Self::PaddingLeft,
        Self::PaddingTop,
        Self::PaddingRight,
        Self::PaddingBottom,
        Self::CounterAxisSpacing,
        Self::GridRowGap,
        Self::GridColumnGap,
        Self::Opacity,
        Self::Width,
        Self::Height,
        Self::MinWidth,
        Self::MaxWidth,
        Self::MinHeight,
        Self::MaxHeight,
        Self::X,
        Self::Y,
        Self::Rotation,
        Self::FontSize,
        Self::LetterSpacing,
        Self::LineHeight,
    ];

    /// A field a bound number sets, a text style's weight included; text, visibility, and the font's
    /// family and style take other values.
    pub fn is_numeric(self) -> bool {
        !matches!(
            self,
            Self::Text | Self::Visible | Self::FontFamily | Self::FontStyle
        )
    }

    /// A part of a face that a bound name sets.
    pub fn is_font(self) -> bool {
        matches!(self, Self::FontFamily | Self::FontStyle)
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
#[derive(Debug, Clone, Copy, PartialEq, Eq, Hash, PartialOrd, Ord)]
pub enum PaintList {
    Fills,
    Strokes,
}

impl PaintList {
    pub const ALL: [Self; 2] = [Self::Fills, Self::Strokes];

    fn name(self) -> &'static str {
        match self {
            Self::Fills => "fills",
            Self::Strokes => "strokes",
        }
    }

    /// The record's paints of this list.
    pub fn of(self, record: &NodeChange) -> Option<&Vec<Paint>> {
        match self {
            Self::Fills => record.fill_paints(),
            Self::Strokes => record.stroke_paints(),
        }
    }

    pub fn of_mut(self, record: &mut NodeChange) -> Option<&mut Vec<Paint>> {
        match self {
            Self::Fills => record.fill_paints_mut(),
            Self::Strokes => record.stroke_paints_mut(),
        }
    }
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
    /// The scene graph's key for the binding: the field's name, `fills/0/color`, or
    /// `effects/0/radius`.
    pub fn key(self) -> String {
        match self {
            Self::Field(field) => field.name().to_owned(),
            Self::Paint { list, index } => format!("{}/{index}/color", list.name()),
            Self::Effect { index, property } => format!("effects/{index}/{}", property.name()),
        }
    }
}
