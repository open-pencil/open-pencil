//! Layers sized as a share of their parent or the viewport
//! (`packages/scene-graph/src/layout/relative.ts`).

use open_pencil_fig::constraints::{Axis, resized_in_place};
use open_pencil_fig::expand::OccurrenceId;
use open_pencil_fig::model::ConstraintType;

use super::{Page, Placed, Size, locked_ratio};
use crate::convert::{Basis, Kind, Layer, MAX_LENGTH, RelativeSize};

fn is_viewport(kind: Kind) -> bool {
    matches!(
        kind,
        Kind::Frame | Kind::Component | Kind::ComponentSet | Kind::Instance
    )
}

impl Page<'_> {
    /// The size of the frame on the page a layer is, or is in, unless a group or section holds it
    /// there.
    pub(super) fn viewport(&self, at: OccurrenceId) -> Option<Size> {
        let mut top = at;
        loop {
            let parent = self.expansion.occurrences[top].parent;
            if parent == OccurrenceId::NONE {
                return None;
            }
            if self.layer(parent)?.node_type == Kind::Canvas {
                let layer = self.layer(top)?;
                return is_viewport(layer.node_type).then(|| Size::from(&layer.placement));
            }
            top = parent;
        }
    }
}

/// An axis at another size, held where its constraint pins it. One a stretch turned over holds the
/// edge it was pinned to instead.
fn sized(axis: Axis, size: f64, constraint: &ConstraintType) -> Axis {
    let position = if axis.flipped {
        axis.position + axis.size
    } else {
        axis.position
    };
    let size = size.min(MAX_LENGTH);
    resized_in_place(Axis::at(position, axis.size), size, Some(constraint))
}

/// The box with each side that is a share taking its share of `parent`, or of the viewport.
/// `parent` is `None` for a layer in a group, which is no box to be a share of.
pub(super) fn shared_box(
    layer: &Layer,
    placed: Placed,
    parent: Option<Size>,
    viewport: Option<Size>,
) -> Placed {
    let share = |relative: Option<&RelativeSize>, side: fn(Size) -> f64| {
        let relative = relative?;
        let basis = match relative.basis {
            Basis::Parent => parent,
            Basis::Viewport => viewport,
        };
        Some((side(basis?) * relative.percent / 100.0).clamp(0.0, MAX_LENGTH))
    };
    let width = share(layer.relative_width.as_ref(), |size| size.width);
    let height = share(layer.relative_height.as_ref(), |size| size.height);
    let horizontal = layer.shape.horizontal_constraint.saved();
    let vertical = layer.shape.vertical_constraint.saved();
    let Placed { mut x, mut y } = placed;
    if let Some(width) = width {
        x = sized(x, width, &horizontal);
    }
    if let Some(height) = height {
        y = sized(y, height, &vertical);
    }
    match (locked_ratio(layer), width, height) {
        (Some(ratio), Some(_), None) => y = sized(y, x.size / ratio, &vertical),
        (Some(ratio), None, Some(_)) => x = sized(x, y.size * ratio, &horizontal),
        _ => {}
    }
    Placed { x, y }
}
