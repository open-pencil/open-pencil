//! A record's auto layout, as a container and as a child (`convertLayoutProps`).

use open_pencil_fig::model::{
    NodeChange, StackAlign, StackCounterAlign, StackCounterAlignContent, StackJustify, StackMode,
    StackPositioning, StackSize, StackWrap,
};
use serde::Serialize;

use super::{finite, plugin_data};

/// The layout version from which a frame is never smaller than its padding. Figma wrote no
/// version before it, so a frame saved without one follows the older rule.
const PADDING_HOLDS_SIZE_LAYOUT_VERSION: u32 = 1;

#[derive(Debug, Clone, PartialEq, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct Layout {
    pub layout_mode: &'static str,
    pub item_spacing: f64,
    pub padding_top: f64,
    pub padding_bottom: f64,
    pub padding_left: f64,
    pub padding_right: f64,
    pub primary_axis_sizing: &'static str,
    pub counter_axis_sizing: &'static str,
    pub primary_axis_align: &'static str,
    pub counter_axis_align: &'static str,
    pub layout_wrap: &'static str,
    /// The space between wrapped lines; `None` while it follows the item spacing.
    pub counter_axis_spacing: Option<f64>,
    pub layout_positioning: &'static str,
    pub layout_grow: f64,
    pub layout_align_self: &'static str,
    pub counter_axis_align_content: &'static str,
    pub item_reverse_z_index: bool,
    pub strokes_included_in_layout: bool,
    pub shrinks_past_padding: bool,
    pub layout_direction: &'static str,
}

fn sizing(size: Option<&StackSize>) -> &'static str {
    match size {
        Some(StackSize::ResizeToFit | StackSize::ResizeToFitWithImplicitSize) => "HUG",
        _ => "FIXED",
    }
}

fn primary_align(align: Option<&StackJustify>) -> &'static str {
    match align {
        Some(StackJustify::Center) => "CENTER",
        Some(StackJustify::Max) => "MAX",
        Some(StackJustify::SpaceBetween | StackJustify::SpaceEvenly) => "SPACE_BETWEEN",
        _ => "MIN",
    }
}

/// The counter axis alignment by the field Figma writes now, or by the one it wrote before.
fn counter_align(record: &NodeChange) -> &'static str {
    match record.stack_counter_align_items() {
        Some(StackAlign::Center) => "CENTER",
        Some(StackAlign::Max) => "MAX",
        Some(StackAlign::Baseline) => "BASELINE",
        Some(_) => "MIN",
        None => match record.stack_counter_align() {
            Some(StackCounterAlign::Center) => "CENTER",
            Some(StackCounterAlign::Max) => "MAX",
            Some(StackCounterAlign::Stretch) => "STRETCH",
            Some(StackCounterAlign::Baseline) => "BASELINE",
            _ => "MIN",
        },
    }
}

fn align_self(align: Option<&StackCounterAlign>) -> &'static str {
    match align {
        Some(StackCounterAlign::Min) => "MIN",
        Some(StackCounterAlign::Center) => "CENTER",
        Some(StackCounterAlign::Max) => "MAX",
        Some(StackCounterAlign::Stretch) => "STRETCH",
        Some(StackCounterAlign::Baseline) => "BASELINE",
        _ => "AUTO",
    }
}

impl Layout {
    /// Whether the layer is a container sized by its layers along either axis.
    pub(super) fn hugs(&self) -> bool {
        self.layout_mode != "NONE"
            && [self.primary_axis_sizing, self.counter_axis_sizing].contains(&"HUG")
    }

    pub(super) fn of(record: &NodeChange) -> Self {
        let layout_mode = match record.stack_mode() {
            Some(StackMode::Horizontal) => "HORIZONTAL",
            Some(StackMode::Vertical) => "VERTICAL",
            _ => "NONE",
        };
        let stacks = layout_mode != "NONE";
        let zero = |value| finite(value).unwrap_or(0.0);
        let padding = zero(record.stack_padding());
        let side = |value| finite(value).unwrap_or(padding);
        Self {
            layout_mode,
            item_spacing: zero(record.stack_spacing()),
            padding_top: side(record.stack_vertical_padding()),
            padding_bottom: side(record.stack_padding_bottom()),
            padding_left: side(record.stack_horizontal_padding()),
            padding_right: side(record.stack_padding_right()),
            primary_axis_sizing: match record.stack_primary_sizing() {
                None if stacks => "HUG",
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
                Some(StackWrap::Wrap) => "WRAP",
                _ => "NO_WRAP",
            },
            // Figma saves NaN while the space between wrapped lines follows the item spacing.
            counter_axis_spacing: match record.stack_counter_spacing() {
                Some(spacing) if spacing.is_nan() => None,
                spacing => Some(zero(spacing)),
            },
            layout_positioning: match record.stack_positioning() {
                Some(StackPositioning::Absolute) => "ABSOLUTE",
                _ => "AUTO",
            },
            layout_grow: zero(record.stack_child_primary_grow()),
            layout_align_self: align_self(record.stack_child_align_self()),
            counter_axis_align_content: match record.stack_counter_align_content() {
                Some(StackCounterAlignContent::SpaceBetween) => "SPACE_BETWEEN",
                _ => "AUTO",
            },
            item_reverse_z_index: record.stack_reverse_z_index().unwrap_or(false),
            strokes_included_in_layout: record.borders_take_space().unwrap_or(false),
            shrinks_past_padding: stacks
                && record.stack_layout_version().unwrap_or(0) < PADDING_HOLDS_SIZE_LAYOUT_VERSION,
            layout_direction: plugin_data::direction(record, "layoutDirection"),
        }
    }
}
