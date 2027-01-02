//! A record's auto layout, as a container and as a child (`convertLayoutProps`), and the
//! box Figma laid it out in.

use open_pencil_fig::model::{
    NodeChange, StackAlign, StackCounterAlign, StackCounterAlignContent, StackJustify, StackMode,
    StackPositioning, StackSize, StackWrap,
};
use serde::Serialize;
use serde_with::skip_serializing_none;

use super::Placement;
use super::grid::{CellAlign, Grid};
use super::plugin_data::{self, Direction};
use crate::records::{finite, finite_or_zero};

/// The layout version from which a frame is never smaller than its padding. Figma wrote no
/// version before it, so a frame saved without one follows the older rule.
const PADDING_HOLDS_SIZE_LAYOUT_VERSION: u32 = 1;

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize)]
#[serde(rename_all = "SCREAMING_SNAKE_CASE")]
pub enum LayoutMode {
    None,
    Horizontal,
    Vertical,
    Grid,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize)]
#[serde(rename_all = "SCREAMING_SNAKE_CASE")]
pub enum AxisSizing {
    Fixed,
    Hug,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize)]
#[serde(rename_all = "SCREAMING_SNAKE_CASE")]
pub enum PrimaryAlign {
    Min,
    Center,
    Max,
    SpaceBetween,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize)]
#[serde(rename_all = "SCREAMING_SNAKE_CASE")]
pub enum CounterAlign {
    Min,
    Center,
    Max,
    Stretch,
    Baseline,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize)]
#[serde(rename_all = "SCREAMING_SNAKE_CASE")]
pub enum LayoutWrap {
    NoWrap,
    Wrap,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize)]
#[serde(rename_all = "SCREAMING_SNAKE_CASE")]
pub enum LayoutPositioning {
    Auto,
    Absolute,
}

/// A child's own counter axis alignment, or `Auto` for its container's.
#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize)]
#[serde(rename_all = "SCREAMING_SNAKE_CASE")]
pub enum AlignSelf {
    Auto,
    Min,
    Center,
    Max,
    Stretch,
    Baseline,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize)]
#[serde(rename_all = "SCREAMING_SNAKE_CASE")]
pub enum AlignContent {
    Auto,
    SpaceBetween,
}

#[derive(Debug, Clone, PartialEq, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct Layout {
    pub layout_mode: LayoutMode,
    pub item_spacing: f64,
    pub padding_top: f64,
    pub padding_bottom: f64,
    pub padding_left: f64,
    pub padding_right: f64,
    pub primary_axis_sizing: AxisSizing,
    pub counter_axis_sizing: AxisSizing,
    pub primary_axis_align: PrimaryAlign,
    pub counter_axis_align: CounterAlign,
    pub layout_wrap: LayoutWrap,
    /// The space between wrapped lines; `None` while it follows the item spacing.
    pub counter_axis_spacing: Option<f64>,
    #[serde(flatten)]
    pub grid: Option<Grid>,
    /// A grid's gaps, or those a variable gives any layer.
    #[serde(skip_serializing_if = "Option::is_none")]
    pub grid_row_gap: Option<f64>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub grid_column_gap: Option<f64>,
    pub grid_child_horizontal_align: CellAlign,
    pub grid_child_vertical_align: CellAlign,
    pub layout_positioning: LayoutPositioning,
    pub layout_grow: f64,
    pub layout_align_self: AlignSelf,
    pub counter_axis_align_content: AlignContent,
    pub item_reverse_z_index: bool,
    pub strokes_included_in_layout: bool,
    pub shrinks_past_padding: bool,
    pub layout_direction: Direction,
}

fn sizing(size: Option<&StackSize>) -> AxisSizing {
    match size {
        Some(StackSize::ResizeToFit | StackSize::ResizeToFitWithImplicitSize) => AxisSizing::Hug,
        _ => AxisSizing::Fixed,
    }
}

fn primary_align(align: Option<&StackJustify>) -> PrimaryAlign {
    match align {
        Some(StackJustify::Center) => PrimaryAlign::Center,
        Some(StackJustify::Max) => PrimaryAlign::Max,
        Some(StackJustify::SpaceBetween | StackJustify::SpaceEvenly) => PrimaryAlign::SpaceBetween,
        _ => PrimaryAlign::Min,
    }
}

/// The counter axis alignment by the field Figma writes now, or by the one it wrote before.
fn counter_align(record: &NodeChange) -> CounterAlign {
    match record.stack_counter_align_items() {
        Some(StackAlign::Center) => CounterAlign::Center,
        Some(StackAlign::Max) => CounterAlign::Max,
        Some(StackAlign::Baseline) => CounterAlign::Baseline,
        // The schema here lists no stretch for this field; a file's own may.
        Some(StackAlign::Unlisted(name)) if name.as_str() == "STRETCH" => CounterAlign::Stretch,
        Some(_) => CounterAlign::Min,
        None => match record.stack_counter_align() {
            Some(StackCounterAlign::Center) => CounterAlign::Center,
            Some(StackCounterAlign::Max) => CounterAlign::Max,
            Some(StackCounterAlign::Stretch) => CounterAlign::Stretch,
            Some(StackCounterAlign::Baseline) => CounterAlign::Baseline,
            _ => CounterAlign::Min,
        },
    }
}

fn align_self(align: Option<&StackCounterAlign>) -> AlignSelf {
    match align {
        Some(StackCounterAlign::Min) => AlignSelf::Min,
        Some(StackCounterAlign::Center) => AlignSelf::Center,
        Some(StackCounterAlign::Max) => AlignSelf::Max,
        Some(StackCounterAlign::Stretch) => AlignSelf::Stretch,
        Some(StackCounterAlign::Baseline) => AlignSelf::Baseline,
        _ => AlignSelf::Auto,
    }
}

impl Layout {
    /// Whether the layer is a stack sized by its layers along either axis.
    pub(super) fn hugs(&self) -> bool {
        matches!(
            self.layout_mode,
            LayoutMode::Horizontal | LayoutMode::Vertical
        ) && [self.primary_axis_sizing, self.counter_axis_sizing].contains(&AxisSizing::Hug)
    }

    pub(super) fn of(record: &NodeChange) -> Self {
        let grid = Grid::of(record);
        let layout_mode = match record.stack_mode() {
            Some(StackMode::Horizontal) => LayoutMode::Horizontal,
            Some(StackMode::Vertical) => LayoutMode::Vertical,
            _ if grid.is_some() => LayoutMode::Grid,
            _ => LayoutMode::None,
        };
        let stacks = matches!(layout_mode, LayoutMode::Horizontal | LayoutMode::Vertical);
        let padding = finite_or_zero(record.stack_padding());
        let side = |value| finite(value).unwrap_or(padding);
        Self {
            layout_mode,
            item_spacing: finite_or_zero(record.stack_spacing()),
            padding_top: side(record.stack_vertical_padding()),
            padding_bottom: side(record.stack_padding_bottom()),
            padding_left: side(record.stack_horizontal_padding()),
            padding_right: side(record.stack_padding_right()),
            primary_axis_sizing: match record.stack_primary_sizing() {
                None if stacks || record.stack_mode() == Some(&StackMode::Grid) => AxisSizing::Hug,
                size => sizing(size),
            },
            counter_axis_sizing: sizing(record.stack_counter_sizing()),
            primary_axis_align: primary_align(
                record
                    .stack_primary_align_items()
                    .or_else(|| record.stack_justify()),
            ),
            counter_axis_align: counter_align(record),
            layout_wrap: match record.stack_wrap() {
                Some(StackWrap::Wrap) => LayoutWrap::Wrap,
                _ => LayoutWrap::NoWrap,
            },
            // Figma saves NaN while the space between wrapped lines follows the item spacing.
            counter_axis_spacing: match record.stack_counter_spacing() {
                Some(spacing) if spacing.is_nan() => None,
                spacing => Some(finite_or_zero(spacing)),
            },
            grid_row_gap: grid
                .is_some()
                .then(|| finite_or_zero(record.grid_row_gap())),
            grid_column_gap: grid
                .is_some()
                .then(|| finite_or_zero(record.grid_column_gap())),
            grid_child_horizontal_align: CellAlign::of(record.grid_child_horizontal_align()),
            grid_child_vertical_align: CellAlign::of(record.grid_child_vertical_align()),
            grid,
            layout_positioning: match record.stack_positioning() {
                Some(StackPositioning::Absolute) => LayoutPositioning::Absolute,
                _ => LayoutPositioning::Auto,
            },
            layout_grow: finite_or_zero(record.stack_child_primary_grow()),
            layout_align_self: align_self(record.stack_child_align_self()),
            counter_axis_align_content: match record.stack_counter_align_content() {
                Some(StackCounterAlignContent::SpaceBetween) => AlignContent::SpaceBetween,
                _ => AlignContent::Auto,
            },
            item_reverse_z_index: record.stack_reverse_z_index().unwrap_or(false),
            strokes_included_in_layout: record.borders_take_space().unwrap_or(false),
            shrinks_past_padding: stacks
                && record.stack_layout_version().unwrap_or(0) < PADDING_HOLDS_SIZE_LAYOUT_VERSION,
            layout_direction: plugin_data::direction(record, "layoutDirection"),
        }
    }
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

/// The box of a painted stack that hugs its layers, or of a text's lines.
pub(super) fn derived_layout(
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

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn stretches_by_a_name_only_a_newer_schema_lists() {
        let align = |name: &str| {
            let mut record = NodeChange::default();
            record.set_stack_counter_align_items(Some(StackAlign::Unlisted(Box::new(name.into()))));
            counter_align(&record)
        };
        assert_eq!(align("STRETCH"), CounterAlign::Stretch);
        assert_eq!(align("ANOTHER"), CounterAlign::Min);
    }
}
