//! The box of a text on a path (`packages/fig/src/node-change/path/text-layout.ts`). Figma's is
//! tighter than what the text paints, and a frame clips by its layers' boxes, so the layer's grows
//! to its lettering while everything it draws stays where it is on the page.

use kurbo::{Affine, Insets, Rect, Vec2};
use open_pencil_fig::Blobs;
use open_pencil_fig::model::NodeChange;
use serde::{Deserialize, Serialize};

use super::outline::saved_bounds;
use super::vector::text_path;
use super::{Layer, plugin_data};

/// Kept between the lettering and a side that grows to it.
const MARGIN: f64 = 1.0;

/// The box a text's path is drawn in, in the layer's own coordinates.
#[derive(Debug, Clone, Copy, PartialEq, Serialize, Deserialize)]
pub struct TextPathBox {
    pub x: f64,
    pub y: f64,
    pub width: f64,
    pub height: f64,
}

impl TextPathBox {
    fn is_valid(&self) -> bool {
        (self.x + self.y + self.width + self.height).is_finite()
            && self.width > 0.0
            && self.height > 0.0
    }

    pub(crate) fn scale(&mut self, x: f64, y: f64) {
        self.x *= x;
        self.y *= y;
        self.width *= x;
        self.height *= y;
    }
}

/// The box OpenPencil saved for a text's path, where a resize left it, in the box the record has.
fn saved_box(record: &NodeChange) -> Option<TextPathBox> {
    plugin_data::json(record, "textPathBox").filter(TextPathBox::is_valid)
}

/// The box OpenPencil saved for the path of a text on one; none where the record's path cannot be
/// read, since its layer is then a text like any other.
pub(crate) fn saved_path_box(record: &NodeChange, blobs: &Blobs<'_>) -> Option<TextPathBox> {
    saved_box(record).filter(|_| text_path(record, blobs).is_some())
}

/// How far a side at `past` the box's reaches out of it, with the margin where it does.
fn overflow(past: f64) -> f64 {
    if past > 0.0 { past + MARGIN } else { 0.0 }
}

impl Layer {
    /// How far the text's outlines and glyphs reach past each side of its box.
    fn lettering_overflow(&self, blobs: &Blobs<'_>) -> Insets {
        let size = &self.placement;
        let outlines = self.vector.fill_geometry.iter();
        let outlines = outlines.chain(&self.vector.stroke_geometry);
        let own = Rect::new(0.0, 0.0, size.width, size.height);
        let mut painted = saved_bounds(outlines, blobs).unwrap_or(own);
        for glyph in &self.text.derived_text_glyphs {
            // A glyph is known by its baseline, so its font size stands for how far it reaches.
            let em = glyph.font_size.unwrap_or(0.0);
            painted = painted.union(Rect::new(
                glyph.x - em * 0.25,
                glyph.y - em,
                glyph.x + em,
                glyph.y + em * 0.35,
            ));
        }
        Insets::new(
            overflow(-painted.x0),
            overflow(-painted.y0),
            overflow(painted.x1 - size.width),
            overflow(painted.y1 - size.height),
        )
    }

    fn move_lettering(&mut self, by: Vec2) {
        self.vector.place_outlines(Affine::translate(by));
        for glyph in &mut self.text.derived_text_glyphs {
            glyph.x += by.x;
            glyph.y += by.y;
        }
    }

    /// Grows a text on a path to its lettering, and says where its path is in the box it then has.
    pub(super) fn fit_to_lettering(&mut self, record: &NodeChange, blobs: &Blobs<'_>) {
        if self.vector.text_path_data.is_none() {
            return;
        }
        let overflow = self.lettering_overflow(blobs);
        let origin = Vec2::new(overflow.x0, overflow.y0);
        let mut path = saved_box(record).unwrap_or(TextPathBox {
            x: 0.0,
            y: 0.0,
            width: self.placement.width,
            height: self.placement.height,
        });
        path.x += origin.x;
        path.y += origin.y;
        self.vector.text_path_box = Some(Box::new(path));
        let own = Rect::new(0.0, 0.0, self.placement.width, self.placement.height);
        self.placement = self.placement.covering(own + overflow, false);
        if origin != Vec2::ZERO {
            self.move_lettering(origin);
        }
    }
}
