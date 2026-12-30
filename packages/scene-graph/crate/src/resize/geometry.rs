//! What a layer's new size changes on it besides its box (`scaledGeometryChanges`, and what a
//! text drops in `textCacheInvalidationChanges`).

use kurbo::Affine;

use super::Size;
use crate::convert::{Kind, Layer, Placement};

/// How much a side grows; a flat side, as a straight line's, has nothing to scale along it.
fn side_scale(before: f64, after: f64) -> f64 {
    if before > 0.0 { after / before } else { 1.0 }
}

/// How far a layer's geometry stretches along each axis, or `None` where it does not.
fn stretch(before: Size, after: Size) -> Option<[f64; 2]> {
    if before.width <= 0.0 && before.height <= 0.0 {
        return None;
    }
    let scale = [
        side_scale(before.width, after.width),
        side_scale(before.height, after.height),
    ];
    (scale != [1.0, 1.0]).then_some(scale)
}

impl Layer {
    /// Takes the box a resize gives the layer.
    pub(super) fn take_box(&mut self, placement: Placement) {
        let start = std::mem::replace(&mut self.placement, placement);
        let (before, after) = (Size::from(&start), Size::from(&placement));
        let scale = stretch(before, after);
        let on_path = self.follows_path();
        let outlined =
            !self.vector.fill_geometry.is_empty() || !self.vector.stroke_geometry.is_empty();
        let path = self.vector.text_path_data.is_some();
        let network = path.then(|| self.vector.vector_network.clone());
        if let Some(scale) = scale {
            self.stretch(scale);
        }
        if self.node_type != Kind::Text || before == after {
            return;
        }
        let only_sized = Placement {
            width: start.width,
            height: start.height,
            ..placement
        } == start;
        // Text without glyphs keeps its path while the resize changes nothing it draws.
        let keeps_path =
            only_sized && !outlined && network.as_ref() == Some(&self.vector.vector_network);
        if (on_path && scale.is_some()) || keeps_path {
            self.derived_layout = None;
        } else {
            self.forget_text_layout();
        }
    }

    /// Whether the layer's saved glyphs run along a path rather than in lines.
    fn follows_path(&self) -> bool {
        let glyphs = &self.text.derived_text_glyphs;
        let turned = |rotation: Option<f64>| rotation.is_some_and(|rotation| rotation != 0.0);
        !glyphs.is_empty()
            && (self.vector.text_path_data.is_some()
                || glyphs.iter().any(|glyph| turned(glyph.rotation)))
    }

    fn stretch(&mut self, [x, y]: [f64; 2]) {
        let on_path = self.follows_path();
        let network = &mut self.vector.vector_network;
        let has_path = network
            .as_ref()
            .is_some_and(|network| !network.segments.is_empty());
        if let Some(network) = network {
            network.scale(x, y);
        }
        // A stroke keeps its weight, so its outline goes where it can be drawn again. Text, and a
        // vector with nothing but its outline, have only that.
        let outline_only =
            self.node_type == Kind::Text || (self.node_type == Kind::Vector && !has_path);
        if !outline_only {
            self.vector.stroke_geometry.clear();
        }
        self.vector.place_outlines(Affine::scale_non_uniform(x, y));
        // Lettering on a path scales with it, its strokes too.
        if !on_path {
            return;
        }
        if let Some(path) = &mut self.vector.text_path_box {
            path.scale(x, y);
        }
        for glyph in &mut self.text.derived_text_glyphs {
            glyph.x *= x;
            glyph.y *= y;
            glyph.scale_x = Some(glyph.scale_x.unwrap_or(1.0) * x);
            glyph.scale_y = Some(glyph.scale_y.unwrap_or(1.0) * y);
        }
        let weight = f64::midpoint(x.abs(), y.abs());
        for stroke in &mut self.strokes.strokes {
            stroke.weight *= weight;
        }
        if let Some(first) = self.strokes.strokes.first() {
            self.strokes.stroke_weight = first.weight;
        }
    }
}
