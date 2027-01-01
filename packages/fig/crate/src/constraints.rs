//! Where constraints put a layer on each axis when its parent takes another size
//! (`packages/scene-graph/src/constrained-axis.ts`).

use crate::model::{ConstraintType, Vector};

/// A layer's place on one axis of its parent.
#[derive(Debug, Clone, Copy, PartialEq)]
pub struct Axis {
    pub position: f64,
    pub size: f64,
    /// Whether a resize past its other edge turned the layer over.
    pub flipped: bool,
}

impl Axis {
    pub fn at(position: f64, size: f64) -> Self {
        Self {
            position,
            size,
            flipped: false,
        }
    }
}

/// The ratio of width to height a layer locked at the size `target` keeps, where it is a size.
pub fn locked_ratio(target: &Vector) -> Option<f64> {
    let is_side = |side: f64| side.is_finite() && side > 0.0;
    (is_side(target.x) && is_side(target.y)).then(|| target.x / target.y)
}

/// `Math.round`, which takes a half up where `f64::round` takes it away from zero.
fn round_half_up(value: f64) -> f64 {
    let rounded = value.round();
    if value - rounded == 0.5 {
        rounded + 1.0
    } else {
        rounded
    }
}

/// A layer's place on an axis once its parent goes from `before` to `after` along it.
pub fn constrained(
    place: Axis,
    before: f64,
    after: f64,
    constraint: Option<&ConstraintType>,
) -> Axis {
    let Axis { position, size, .. } = place;
    let delta = round_half_up(after) - round_half_up(before);
    match constraint {
        Some(ConstraintType::Max) => Axis::at(position + delta, size),
        Some(ConstraintType::Center) => Axis::at(
            position + round_half_up(after / 2.0) - round_half_up(before / 2.0),
            size,
        ),
        Some(ConstraintType::Stretch) => stretched(position, size, size + delta),
        Some(ConstraintType::Scale) if before > 0.0 => {
            let factor = after / before;
            Axis::at(position * factor, size * factor)
        }
        _ => Axis::at(position, size),
    }
}

fn stretched(position: f64, size: f64, stretched: f64) -> Axis {
    if stretched == 0.0 {
        return Axis::at(position, size);
    }
    if stretched > 0.0 {
        return Axis::at(position, stretched);
    }
    Axis {
        position: position + stretched,
        size: -stretched,
        flipped: true,
    }
}

fn pinned_share(constraint: Option<&ConstraintType>) -> f64 {
    match constraint {
        Some(ConstraintType::Max) => 1.0,
        Some(ConstraintType::Center) => 0.5,
        _ => 0.0,
    }
}

/// Figma turns a layer over where its stretch passes zero, then loses its place; this never does.
pub fn moved_by_locked_ratio(
    follower: Option<&ConstraintType>,
    stretched: Option<&ConstraintType>,
    parent_before: f64,
    parent_after: f64,
    follower_per_stretched: f64,
) -> f64 {
    if stretched != Some(&ConstraintType::Stretch) {
        return 0.0;
    }
    let shrunk = round_half_up(parent_before) - round_half_up(parent_after);
    shrunk * follower_per_stretched * pinned_share(follower)
}

fn follows_parent(constraint: Option<&ConstraintType>) -> bool {
    matches!(
        constraint,
        Some(ConstraintType::Stretch | ConstraintType::Scale)
    )
}

/// The axis at `size`, keeping the edge or center its constraint pins where it was placed.
pub fn resized_in_place(placed: Axis, size: f64, constraint: Option<&ConstraintType>) -> Axis {
    match constraint {
        Some(ConstraintType::Max) => Axis::at(placed.position + placed.size - size, size),
        Some(ConstraintType::Center) => {
            Axis::at(placed.position + (placed.size - size) / 2.0, size)
        }
        _ => Axis::at(placed.position, size),
    }
}

/// Both axes with a locked ratio of width to height kept: where one of them follows the parent,
/// it sizes the other.
pub fn keep_locked_ratio(
    x: Axis,
    y: Axis,
    horizontal: Option<&ConstraintType>,
    vertical: Option<&ConstraintType>,
    ratio: Option<f64>,
) -> (Axis, Axis) {
    let Some(ratio) = ratio else {
        return (x, y);
    };
    let flexible_x = follows_parent(horizontal);
    if flexible_x == follows_parent(vertical) {
        return (x, y);
    }
    if flexible_x {
        (x, resized_in_place(y, x.size / ratio, vertical))
    } else {
        (resized_in_place(x, y.size * ratio, horizontal), y)
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn rounds_the_parent_and_not_the_layer() {
        let place = Axis::at(10.25, 40.5);
        let to = |constraint| constrained(place, 100.0, 120.5, Some(&constraint));
        assert_eq!(to(ConstraintType::Max), Axis::at(31.25, 40.5));
        assert_eq!(to(ConstraintType::Stretch), Axis::at(10.25, 61.5));
        assert_eq!(to(ConstraintType::Center), Axis::at(20.25, 40.5));
        assert_eq!(to(ConstraintType::Min), place);
    }

    #[test]
    fn turns_a_layer_over_past_nothing_and_keeps_one_at_nothing() {
        let shrunk = |after| {
            constrained(
                Axis::at(10.0, 40.0),
                100.0,
                after,
                Some(&ConstraintType::Stretch),
            )
        };
        assert_eq!(shrunk(60.0), Axis::at(10.0, 40.0));
        let turned = shrunk(50.0);
        assert!(turned.flipped);
        assert_eq!((turned.position, turned.size), (0.0, 10.0));
    }
}
