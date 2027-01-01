//! Where a page's layers go when a variable gives a frame another size: each follows its
//! constraints, and the layers in it follow in turn (`computeConstrainedResizeChanges` in
//! `packages/scene-graph/src/resize.ts`, as `applyDocumentLayoutBindings` calls it).
//!
//! Only a renderer can measure what a boolean's operands make, so one whose operands change shape
//! takes the box around them.

mod geometry;
mod groups;
mod relative;

use std::collections::HashMap;

use kurbo::{Affine, Size};
use open_pencil_fig::Expansion;
use open_pencil_fig::constraints::{
    Axis, constrained, keep_locked_ratio, locked_ratio, moved_by_locked_ratio, resized_in_place,
};
use open_pencil_fig::expand::OccurrenceId;
use open_pencil_fig::model::{ConstraintType, TextAutoResize};
use typed_index_collections::TiSlice;

use crate::bindings::{BoundSides, BoundSize, LayerValues, same_size};
use crate::convert::{Constraint, Kind, Layer, LayoutMode, LayoutPositioning, Placement};

/// A layer's box in its parent, and the axes a resize turned it over on.
#[derive(Debug, Clone, Copy)]
struct Placed {
    x: Axis,
    y: Axis,
}

impl From<&Placement> for Placed {
    fn from(placement: &Placement) -> Self {
        Self {
            x: Axis::at(placement.x, placement.width),
            y: Axis::at(placement.y, placement.height),
        }
    }
}

impl Placed {
    fn size(&self) -> Size {
        Size::new(self.x.size, self.y.size)
    }
}

/// Containers that own no place: their box is around their layers.
fn is_fitted(kind: Kind) -> bool {
    matches!(kind, Kind::Group | Kind::BooleanOperation)
}

/// Whether resizing a layer moves the ones in it.
fn moves_layers(kind: Kind) -> bool {
    is_fitted(kind)
        || matches!(
            kind,
            Kind::Frame | Kind::Component | Kind::ComponentSet | Kind::Instance | Kind::Slide
        )
}

/// The ratio of width to height a resize keeps. Text sized by its content does not follow it.
fn kept_ratio(layer: &Layer) -> Option<f64> {
    let by_content =
        layer.node_type == Kind::Text && layer.text.text_auto_resize != TextAutoResize::None;
    let target = layer.shape.target_aspect_ratio.as_ref()?;
    locked_ratio(target).filter(|_| !by_content)
}

fn unstretched(constraint: ConstraintType, bound: bool) -> ConstraintType {
    match constraint {
        ConstraintType::Stretch if bound => ConstraintType::Min,
        constraint => constraint,
    }
}

#[derive(Debug, Clone, Copy)]
struct GroupAxes {
    to_frame: Affine,
    turned: bool,
}

impl GroupAxes {
    fn of(group: &Placement) -> Self {
        Self {
            to_frame: group.matrix(false),
            turned: group.is_turned(),
        }
    }

    fn holding(self, group: &Placement) -> Self {
        let inner = Self::of(group);
        Self {
            to_frame: self.to_frame * inner.to_frame,
            turned: self.turned || inner.turned,
        }
    }
}

/// Where a layer's constraints put it once the frame it is in goes from `before` to `after`.
fn constrained_box(
    layer: &Layer,
    at: Placed,
    before: Size,
    after: Size,
    sides: BoundSides,
    turned: bool,
) -> Placed {
    let horizontal = layer.shape.horizontal_constraint.saved();
    let vertical = layer.shape.vertical_constraint.saved();
    let follows = sides.width && sides.height && !turned;
    let moving_ratio = kept_ratio(layer).filter(|_| follows);
    let (move_x, move_y) = moving_ratio.map_or((0.0, 0.0), |ratio| {
        let (h, v) = (Some(&horizontal), Some(&vertical));
        (
            moved_by_locked_ratio(h, v, before.height, after.height, ratio),
            moved_by_locked_ratio(v, h, before.width, after.width, 1.0 / ratio),
        )
    });
    let horizontal = unstretched(horizontal, sides.width);
    let vertical = unstretched(vertical, sides.height);
    let (mut x, mut y) = keep_locked_ratio(
        constrained(at.x, before.width, after.width, Some(&horizontal)),
        constrained(at.y, before.height, after.height, Some(&vertical)),
        Some(&horizontal),
        Some(&vertical),
        placing_ratio(layer, sides),
    );
    x.position += move_x;
    y.position += move_y;
    Placed { x, y }
}

fn placing_ratio(layer: &Layer, sides: BoundSides) -> Option<f64> {
    let bound = sides.width || sides.height;
    kept_ratio(layer).filter(|_| !bound || sides.keep_ratio)
}

/// A box with the sides the layer keeps at the size they had, held where its constraints pin it.
fn with_kept_sides(layer: &Layer, placed: Placed, bound: &LayerValues) -> Placed {
    let keep = |axis: Axis, size: f64, kept: bool, bound: bool, constraint| match (kept, bound) {
        (false, _) => axis,
        (true, true) => Axis::at(axis.position, size),
        (true, false) => resized_in_place(axis, size, Some(constraint)),
    };
    let LayerValues { kept, sides, .. } = bound;
    let size = &layer.placement;
    Placed {
        x: keep(
            placed.x,
            size.width,
            kept.width,
            sides.width,
            &layer.shape.horizontal_constraint.saved(),
        ),
        y: keep(
            placed.y,
            size.height,
            kept.height,
            sides.height,
            &layer.shape.vertical_constraint.saved(),
        ),
    }
}

/// The layers of an expanded page.
pub(crate) struct Page<'p> {
    pub(crate) expansion: &'p Expansion<'p>,
    pub(crate) layers: &'p mut TiSlice<OccurrenceId, Option<Layer>>,
    pub(crate) bound: &'p TiSlice<OccurrenceId, LayerValues>,
}

impl Page<'_> {
    fn layer(&self, at: OccurrenceId) -> Option<&Layer> {
        self.layers[at].as_ref()
    }

    fn children(&self, at: OccurrenceId) -> Vec<OccurrenceId> {
        let children = self.expansion.children_of(at);
        children.filter(|&at| self.layer(at).is_some()).collect()
    }

    /// Gives a layer the size a binding does, and moves the layers in it. A layer above it must
    /// have taken its own first.
    pub(crate) fn resize(&mut self, at: OccurrenceId, size: BoundSize) {
        let Some(layer) = &mut self.layers[at] else {
            return;
        };
        let before = layer.placement.size();
        layer.bind_size(size);
        let after = layer.placement.size();
        let moves = moves_layers(layer.node_type);
        if !moves || same_size(before.width, after.width) && same_size(before.height, after.height)
        {
            return;
        }
        let viewport = self.viewport(at);
        let mut resize = Resize {
            page: self,
            starts: HashMap::new(),
            viewport,
        };
        resize.place_children(at, before, after);
    }
}

/// One frame's resize as it moves the layers in it.
struct Resize<'r, 'p> {
    page: &'r mut Page<'p>,
    /// Where each layer it wrote was before.
    starts: HashMap<OccurrenceId, Placement>,
    /// What `vw` and `vh` measure after it.
    viewport: Option<Size>,
}

impl Resize<'_, '_> {
    /// Where a layer was when the resize began.
    fn start(&self, at: OccurrenceId) -> Option<Placement> {
        let start = self.starts.get(&at).copied();
        start.or_else(|| Some(self.page.layer(at)?.placement))
    }

    fn child_box(
        &self,
        at: OccurrenceId,
        layer: &Layer,
        place: Placed,
        (before, after): (Size, Size),
        group: Option<GroupAxes>,
    ) -> Placed {
        let sides = self.page.bound[at].sides;
        let turned = layer.placement.is_turned() || group.is_some_and(|group| group.turned);
        let placed = constrained_box(layer, place, before, after, sides, turned);
        let ratio = placing_ratio(layer, sides);
        let basis = group.is_none().then_some(after);
        relative::shared_box(layer, placed, ratio, basis, self.viewport)
    }

    /// Gives a layer another place, and nothing it draws another size.
    fn put(&mut self, at: OccurrenceId, placement: Placement) {
        if let Some(layer) = &mut self.page.layers[at] {
            self.starts.entry(at).or_insert(layer.placement);
            layer.placement = placement;
        }
    }

    fn write(&mut self, at: OccurrenceId, placement: Placement) {
        if let Some(layer) = &mut self.page.layers[at] {
            self.starts.entry(at).or_insert(layer.placement);
            layer.take_box(placement);
        }
    }

    /// Places the layers in one that went from `before` to `after`: a frame's by their
    /// constraints, as are those in its groups, and a group's scaled with it.
    fn place_children(&mut self, parent: OccurrenceId, before: Size, after: Size) {
        let Some(layer) = self.page.layer(parent) else {
            return;
        };
        let fitted = is_fitted(layer.node_type);
        let stacks = layer.layout.layout_mode != LayoutMode::None;
        for at in self.page.children(parent) {
            if self.page.bound[at].kept.place {
                continue;
            }
            let Some(child) = self.page.layer(at) else {
                continue;
            };
            let start = child.placement;
            if stacks && child.layout.layout_positioning != LayoutPositioning::Absolute {
                self.place_children(at, start.size(), start.size());
                continue;
            }
            if fitted {
                let scale = |place, before, after| {
                    constrained(place, before, after, Some(&Constraint::Scale.saved()))
                };
                let place = Placed::from(&start);
                let placed = Placed {
                    x: scale(place.x, before.width, after.width),
                    y: scale(place.y, before.height, after.height),
                };
                self.place(at, placed, None);
                continue;
            }
            if is_fitted(child.node_type) {
                self.place_grouped(at, GroupAxes::of(&start), before, after);
                continue;
            }
            let place = Placed::from(&start);
            let placed = self.child_box(at, child, place, (before, after), None);
            self.place(at, placed, None);
        }
    }

    /// Writes a layer's box, which `to_parent` takes to its parent's axes where it is in a
    /// frame's further up, then places the layers in it.
    fn place(&mut self, at: OccurrenceId, placed: Placed, to_parent: Option<Affine>) {
        let Some(layer) = self.page.layer(at) else {
            return;
        };
        let placed = with_kept_sides(layer, placed, &self.page.bound[at]);
        let start = layer.placement;
        let mut position = kurbo::Point::new(placed.x.position, placed.y.position);
        if let Some(to_parent) = to_parent {
            position = to_parent * position;
        }
        // Layout sizes an auto layout frame, so the layers it places itself stay with the size
        // it has.
        let after = if layer.layout.layout_mode == LayoutMode::None {
            placed.size()
        } else {
            start.size()
        };
        self.write(
            at,
            Placement {
                x: position.x,
                y: position.y,
                width: placed.x.size,
                height: placed.y.size,
                flip_x: start.flip_x != placed.x.flipped,
                flip_y: start.flip_y != placed.y.flipped,
                ..start
            },
        );
        self.place_children(at, start.size(), after);
    }
}
