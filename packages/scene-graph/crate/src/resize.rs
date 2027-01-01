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

use kurbo::Size;
use open_pencil_fig::Expansion;
use open_pencil_fig::constraints::{
    Axis, constrained, keep_locked_ratio, locked_ratio, resized_in_place,
};
use open_pencil_fig::expand::OccurrenceId;
use open_pencil_fig::model::TextAutoResize;
use typed_index_collections::TiSlice;

use crate::bindings::{BoundSize, Kept, LayerValues, same_size};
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

/// Where a layer's constraints put it once the frame it is in goes from `before` to `after`.
fn constrained_box(layer: &Layer, at: Placed, before: Size, after: Size) -> Placed {
    let horizontal = layer.shape.horizontal_constraint.saved();
    let vertical = layer.shape.vertical_constraint.saved();
    let (x, y) = keep_locked_ratio(
        constrained(at.x, before.width, after.width, Some(&horizontal)),
        constrained(at.y, before.height, after.height, Some(&vertical)),
        Some(&horizontal),
        Some(&vertical),
        kept_ratio(layer),
    );
    Placed { x, y }
}

/// A box with the sides the layer keeps at the size they had, held where its constraints pin it.
fn with_kept_sides(layer: &Layer, placed: Placed, kept: Kept) -> Placed {
    let keep = |axis: Axis, size: f64, kept: bool, constraint| {
        if kept {
            resized_in_place(axis, size, Some(constraint))
        } else {
            axis
        }
    };
    let size = &layer.placement;
    Placed {
        x: keep(
            placed.x,
            size.width,
            kept.width,
            &layer.shape.horizontal_constraint.saved(),
        ),
        y: keep(
            placed.y,
            size.height,
            kept.height,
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
                self.place_grouped(at, start.matrix(false), before, after);
                continue;
            }
            let placed = constrained_box(child, Placed::from(&start), before, after);
            let placed = relative::shared_box(child, placed, Some(after), self.viewport);
            self.place(at, placed, None);
        }
    }

    /// Writes a layer's box, which `to_parent` takes to its parent's axes where it is in a
    /// frame's further up, then places the layers in it.
    fn place(&mut self, at: OccurrenceId, placed: Placed, to_parent: Option<kurbo::Affine>) {
        let Some(layer) = self.page.layer(at) else {
            return;
        };
        let placed = with_kept_sides(layer, placed, self.page.bound[at].kept);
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
