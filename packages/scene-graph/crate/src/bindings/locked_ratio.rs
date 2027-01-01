use open_pencil_fig::constraints::locked_ratio;
use open_pencil_fig::expand::OccurrenceId;
use open_pencil_fig::model::{
    NodeChange, StackAlign, StackCounterAlign, StackMode, StackPositioning, StackSize,
    TextAutoResize,
};

use super::context::Context;
use super::fields::{Field, Target};
use super::layers::is_text;
use super::passes::{BoundSides, BoundSize, same_size};
use crate::convert::Grid;
use crate::records::UNSIZED_LAYER_SIDE;

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
enum Axis {
    Horizontal,
    Vertical,
}

/// The primary axis a layer lays its children out along; a grid's is horizontal.
/// A grid the scene cannot hold is a plain frame, which has none.
fn auto_layout_axis(record: &NodeChange) -> Option<Axis> {
    match record.stack_mode()? {
        StackMode::Horizontal => Some(Axis::Horizontal),
        StackMode::Grid => Grid::of(record).map(|_| Axis::Horizontal),
        StackMode::Vertical => Some(Axis::Vertical),
        _ => None,
    }
}

fn sizes_to_content(record: &NodeChange) -> bool {
    !matches!(record.text_auto_resize(), None | Some(TextAutoResize::None))
}

fn enforced_ratio(record: &NodeChange) -> Option<f64> {
    if is_text(record) && sizes_to_content(record) {
        return None;
    }
    locked_ratio(record.target_aspect_ratio()?.value.as_ref()?)
}

fn counter_axis_stretches(parent: &NodeChange) -> bool {
    match parent.stack_counter_align_items() {
        Some(StackAlign::Unlisted(name)) => name.as_str() == "STRETCH",
        Some(_) => false,
        None => matches!(
            parent.stack_counter_align(),
            Some(StackCounterAlign::Stretch)
        ),
    }
}

fn aligns_self_automatically(record: &NodeChange) -> bool {
    matches!(
        record.stack_child_align_self(),
        None | Some(StackCounterAlign::Auto | StackCounterAlign::Unlisted(_))
    )
}

fn fills(parent: &NodeChange, parent_axis: Axis, record: &NodeChange, axis: Axis) -> bool {
    if axis == parent_axis {
        return record.stack_child_primary_grow().unwrap_or(0.0) > 0.0;
    }
    if record.stack_child_align_self() == Some(&StackCounterAlign::Stretch) {
        return true;
    }
    // A grid places its children in cells, which its own alignment does not stretch.
    aligns_self_automatically(record)
        && parent.stack_mode() != Some(&StackMode::Grid)
        && counter_axis_stretches(parent)
}

fn hugs_sizing(sizing: Option<&StackSize>) -> bool {
    matches!(
        sizing,
        Some(StackSize::ResizeToFit | StackSize::ResizeToFitWithImplicitSize)
    )
}

fn hugs(record: &NodeChange, axis: Axis) -> bool {
    if is_text(record) {
        return match record.text_auto_resize() {
            Some(TextAutoResize::WidthAndHeight) => true,
            Some(TextAutoResize::Height) => axis == Axis::Vertical,
            _ => false,
        };
    }
    match auto_layout_axis(record) {
        Some(primary) if primary == axis => {
            record.stack_primary_sizing().is_none() || hugs_sizing(record.stack_primary_sizing())
        }
        Some(_) => hugs_sizing(record.stack_counter_sizing()),
        None => false,
    }
}

fn is_fixed(parent: Option<&NodeChange>, record: &NodeChange, axis: Axis) -> bool {
    let absolute = record.stack_positioning() == Some(&StackPositioning::Absolute);
    let filling = parent
        .filter(|_| !absolute)
        .and_then(|parent| Some((parent, auto_layout_axis(parent)?)));
    if let Some((parent, parent_axis)) = filling
        && fills(parent, parent_axis, record, axis)
    {
        return false;
    }
    let in_auto_layout = filling.is_some() || auto_layout_axis(record).is_some();
    !(hugs(record, axis) && in_auto_layout)
}

pub(super) fn saved_side(record: &NodeChange, field: Field) -> f64 {
    let Some(size) = record.size() else {
        return UNSIZED_LAYER_SIDE;
    };
    let side = if field == Field::Width {
        size.x
    } else {
        size.y
    };
    if side.is_finite() { side } else { 0.0 }
}

fn other_size(field: Field) -> Option<(Field, Axis)> {
    match field {
        Field::Width => Some((Field::Height, Axis::Vertical)),
        Field::Height => Some((Field::Width, Axis::Horizontal)),
        _ => None,
    }
}

impl Context<'_> {
    pub(super) fn locks_ratio(&self, occurrence: OccurrenceId) -> bool {
        enforced_ratio(&self.layer(occurrence).record).is_some()
    }

    pub(super) fn bound_sides(
        &self,
        occurrence: OccurrenceId,
        kept: BoundSize,
        resized: BoundSize,
    ) -> BoundSides {
        let record = &self.layer(occurrence).record;
        let width = resized.width.or(kept.width);
        let height = resized.height.or(kept.height);
        let follows = |field| self.ratio_follower(occurrence, field).is_some();
        match (width, height) {
            (Some(width), Some(height)) => {
                let saved_width = saved_side(record, Field::Width);
                let saved_height = saved_side(record, Field::Height);
                let keep_ratio = enforced_ratio(record).is_some_and(|ratio| {
                    same_size(saved_width, saved_height * ratio) && same_size(width, height * ratio)
                });
                BoundSides {
                    width: true,
                    height: true,
                    keep_ratio,
                }
            }
            (width, height) => BoundSides {
                width: width.is_some() || height.is_some() && follows(Field::Height),
                height: height.is_some() || width.is_some() && follows(Field::Width),
                keep_ratio: false,
            },
        }
    }

    fn ratio_follower(&self, occurrence: OccurrenceId, field: Field) -> Option<(Field, f64)> {
        let (follower, follower_axis) = other_size(field)?;
        let layer = self.layer(occurrence);
        let record = &layer.record;
        let ratio = enforced_ratio(record)?;
        let follower_bound = layer
            .bindings
            .iter()
            .any(|binding| binding.target == Target::Field(follower));
        if follower_bound {
            return None;
        }
        let parent = layer.parent.some();
        let parent = parent.map(|parent| &*self.layer(parent).record);
        is_fixed(parent, record, follower_axis).then_some((follower, ratio))
    }

    pub(super) fn size_following_locked_ratio(
        &self,
        occurrence: OccurrenceId,
        field: Field,
        value: f64,
    ) -> Option<(Field, f64)> {
        let (follower, ratio) = self.ratio_follower(occurrence, field)?;
        let followed = if field == Field::Width {
            value / ratio
        } else {
            value * ratio
        };
        Some((follower, followed))
    }
}
