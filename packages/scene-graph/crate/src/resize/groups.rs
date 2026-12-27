//! Groups and booleans in a frame that resizes. They own no constraints: each layer in one keeps
//! its place in the frame by its own, and the group then fits around them (`placeGroupedLayers`,
//! and `packages/scene-graph/src/group-bounds.ts`).

use kurbo::{Affine, Point, Rect, Vec2};
use open_pencil_fig::expand::OccurrenceId;
use open_pencil_fig::model::StrokeAlign;

use super::{Placed, Resize, Size, constrained_box, is_fitted, relative};
use crate::convert::{Kind, Layer, Placement};

const FIT_TOLERANCE: f64 = 1e-9;

/// Files save boxes with float rounding, a few thousandths of a pixel off their operands.
const SAVED_BOX_SLACK: f64 = 0.01;

fn unchanged(value: f64, previous: f64) -> bool {
    (value - previous).abs() <= FIT_TOLERANCE * previous.abs().max(1.0)
}

fn same_place(start: &Placement, placed: &Placement) -> bool {
    unchanged(placed.x, start.x) && unchanged(placed.y, start.y)
}

fn same_shape(start: &Placement, placed: &Placement) -> bool {
    unchanged(placed.width, start.width)
        && unchanged(placed.height, start.height)
        && placed.flip_x == start.flip_x
        && placed.flip_y == start.flip_y
}

fn own_box(placement: &Placement) -> Rect {
    Rect::new(0.0, 0.0, placement.width, placement.height)
}

fn union(boxes: impl IntoIterator<Item = Rect>) -> Option<Rect> {
    boxes.into_iter().reduce(|all, next| all.union(next))
}

/// How far a layer's strokes reach past its shape, but for mitered corners and arrowheads.
fn stroke_reach(layer: &Layer) -> f64 {
    let network = layer.vector.vector_network.as_ref();
    let open = network.is_some_and(|network| {
        let encloses = |segment| {
            let mut loops = network.regions.iter().flat_map(|region| &region.loops);
            loops.any(|segments| segments.iter().any(|&at| at as usize == segment))
        };
        (0..network.segments.len()).any(|segment| !encloses(segment))
    });
    let sided = network.is_none_or(|network| !network.regions.is_empty());
    let shape = &layer.shape;
    let sides = if shape.independent_stroke_weights && layer.has_sides() {
        shape
            .border_top_weight
            .max(shape.border_right_weight)
            .max(shape.border_bottom_weight)
            .max(shape.border_left_weight)
    } else {
        0.0
    };
    let strokes = layer.strokes.strokes.iter();
    strokes
        .filter(|stroke| stroke.paint.visible)
        .map(|stroke| {
            let weight = stroke.weight.max(sides);
            match &stroke.align {
                _ if layer.node_type == Kind::Line => weight,
                StrokeAlign::Outside if sided => weight,
                StrokeAlign::Inside if sided && !open => 0.0,
                _ => weight / 2.0,
            }
        })
        .fold(0.0, f64::max)
}

impl Layer {
    /// Whether each side of the layer can have a stroke weight of its own.
    fn has_sides(&self) -> bool {
        matches!(
            self.node_type,
            Kind::Frame
                | Kind::Rectangle
                | Kind::RoundedRectangle
                | Kind::Component
                | Kind::Instance
                | Kind::Section
                | Kind::Group
                | Kind::Slide
        )
    }
}

impl Resize<'_, '_> {
    /// Places the layers in a group, whose axes `to_frame` takes to those of the frame that went
    /// from `before` to `after`.
    pub(super) fn place_grouped(
        &mut self,
        group: OccurrenceId,
        to_frame: Affine,
        before: Size,
        after: Size,
    ) {
        for at in self.page.children(group) {
            if self.page.bound[usize::from(at)].kept.place {
                continue;
            }
            let Some(layer) = self.page.layer(at) else {
                continue;
            };
            let start = layer.placement;
            if is_fitted(layer.node_type) {
                self.place_grouped(at, to_frame * start.matrix(false), before, after);
                continue;
            }
            let Point { x, y } = to_frame * Point::new(start.x, start.y);
            let in_frame = Placed::from(&Placement { x, y, ..start });
            let placed = constrained_box(layer, in_frame, before, after);
            let placed = relative::shared_box(layer, placed, None, self.viewport);
            let to_group = (to_frame.determinant() != 0.0).then(|| to_frame.inverse());
            self.place(at, placed, to_group);
        }
        self.fit(group);
    }

    /// Fits a group to its layers when any of them moved, keeping them where they are on the
    /// canvas.
    fn fit(&mut self, group: OccurrenceId) {
        let children = self.page.children(group);
        let moved = children.iter().any(|&at| {
            let (start, placed) = (self.start(at), self.page.layer(at));
            start.zip(placed).is_some_and(|(start, layer)| {
                let placed = &layer.placement;
                (start.x, start.y, start.width, start.height)
                    != (placed.x, placed.y, placed.width, placed.height)
            })
        });
        let Some(layer) = self.page.layer(group).filter(|_| moved) else {
            return;
        };
        let current = layer.placement;
        let Some((fitted, shift)) = self.fitted(group, layer, &children) else {
            return;
        };
        if unchanged(shift.x, 0.0) && unchanged(shift.y, 0.0) && same_shape(&current, &fitted) {
            return;
        }
        self.put(group, fitted);
        for at in children {
            if let Some(layer) = self.page.layer(at) {
                let Placement { x, y, .. } = layer.placement;
                let back = Placement {
                    x: x - shift.x,
                    y: y - shift.y,
                    ..layer.placement
                };
                self.put(at, back);
            }
        }
    }

    /// The box a group takes in its parent, and how far its own axes move under its layers. A
    /// turned boolean, whose box is its result's, keeps the one it has.
    fn fitted(
        &self,
        group: OccurrenceId,
        layer: &Layer,
        children: &[OccurrenceId],
    ) -> Option<(Placement, Vec2)> {
        let current = layer.placement;
        let boolean = layer.node_type == Kind::BooleanOperation;
        let sized = |origin: Point, size: kurbo::Size| Placement {
            x: origin.x,
            y: origin.y,
            width: size.width,
            height: size.height,
            ..current
        };
        if !current.is_turned() {
            let at = Point::new(current.x, current.y);
            let moved = boolean
                .then(|| self.moved_with_operands(group, &current, children))
                .flatten();
            let bounds = moved
                .or_else(|| self.bounds(children, current.matrix(false)))
                .unwrap_or_else(|| Rect::from_origin_size(at, (0.0, 0.0)));
            return Some((sized(bounds.origin(), bounds.size()), bounds.origin() - at));
        }
        if boolean {
            return None;
        }
        let bounds = self.bounds(children, Affine::IDENTITY).unwrap_or_default();
        // Its turn is about its center, so its new box is where its axes still draw the layers in
        // the same place.
        let corner = current.matrix(false) * bounds.origin();
        let turned = sized(Point::ORIGIN, bounds.size());
        let origin = corner - turned.turn(false).translation();
        Some((sized(origin, bounds.size()), bounds.origin().to_vec2()))
    }

    /// The box around the layers a group's box covers, in the axes `to_axes` takes its own to: the
    /// ones it shows, without empty booleans and those a mask cuts.
    fn bounds(&self, children: &[OccurrenceId], to_axes: Affine) -> Option<Rect> {
        let mut after_mask = false;
        let mut boxes = Vec::new();
        for &at in children {
            let Some(layer) = self.page.layer(at).filter(|layer| layer.visible) else {
                continue;
            };
            after_mask |= layer.is_mask;
            let masked = after_mask && !layer.is_mask;
            if masked || self.is_empty_boolean(at, layer) {
                continue;
            }
            let matrix = to_axes * layer.placement.matrix(layer.node_type == Kind::Line);
            boxes.push(matrix.transform_rect_bbox(own_box(&layer.placement)));
        }
        union(boxes)
    }

    /// Whether a boolean has no operands, and no saved shape in their place.
    fn is_empty_boolean(&self, at: OccurrenceId, layer: &Layer) -> bool {
        let Placement { width, height, .. } = layer.placement;
        let has_shape = (width > 0.0 || height > 0.0) && !layer.vector.fill_geometry.is_empty();
        layer.node_type == Kind::BooleanOperation && !has_shape && self.page.children(at).is_empty()
    }

    /// A boolean's box moved with its operands, where all of them it shows moved alike and kept
    /// their shapes, since its result moved with them.
    fn moved_with_operands(
        &self,
        boolean: OccurrenceId,
        current: &Placement,
        operands: &[OccurrenceId],
    ) -> Option<Rect> {
        let mut offset: Option<Vec2> = None;
        let mut drawn = Vec::new();
        for &at in operands {
            let layer = self.page.layer(at)?;
            if !layer.visible {
                continue;
            }
            let start = self.start(at)?;
            let placed = &layer.placement;
            let moved = Vec2::new(placed.x - start.x, placed.y - start.y);
            let first = *offset.get_or_insert(moved);
            if !same_shape(&start, placed)
                || !unchanged(moved.x, first.x)
                || !unchanged(moved.y, first.y)
                || !self.layers_stayed(at)
            {
                return None;
            }
            self.draw(at, Affine::IDENTITY, &mut drawn);
        }
        let offset = offset?;
        let size = self.start(boolean)?;
        // A box its operands do not draw into was saved for operands placed elsewhere.
        let fits = union(drawn).is_some_and(|drawn| {
            drawn.x0 <= SAVED_BOX_SLACK
                && drawn.y0 <= SAVED_BOX_SLACK
                && drawn.x1 >= size.width - SAVED_BOX_SLACK
                && drawn.y1 >= size.height - SAVED_BOX_SLACK
        });
        let origin = Point::new(current.x, current.y) + offset;
        fits.then(|| Rect::from_origin_size(origin, (current.width, current.height)))
    }

    fn layers_stayed(&self, holder: OccurrenceId) -> bool {
        self.page.children(holder).into_iter().all(|at| {
            let (Some(start), Some(layer)) = (self.start(at), self.page.layer(at)) else {
                return true;
            };
            let placed = &layer.placement;
            !layer.visible
                || (same_place(&start, placed)
                    && same_shape(&start, placed)
                    && self.layers_stayed(at))
        })
    }

    /// The boxes a layer drew into when the resize began: those of the layers in it, or its own
    /// with its strokes.
    fn draw(&self, at: OccurrenceId, to_axes: Affine, boxes: &mut Vec<Rect>) {
        let (Some(layer), Some(start)) = (self.page.layer(at), self.start(at)) else {
            return;
        };
        let matrix = to_axes * start.matrix(layer.node_type == Kind::Line);
        let mut shown = self.page.children(at);
        shown.retain(|&at| self.page.layer(at).is_some_and(|layer| layer.visible));
        if shown.is_empty() {
            let reach = stroke_reach(layer);
            boxes.push(matrix.transform_rect_bbox(own_box(&start).inflate(reach, reach)));
        }
        for at in shown {
            self.draw(at, matrix, boxes);
        }
    }
}
