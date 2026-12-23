//! Where a record places its layer: its size, and the position, rotation, skew, and mirroring its
//! transform holds (`convertFigmaTransformProps`, `localTransformFromWorld`).

use open_pencil_fig::model::{Matrix, NodeChange, NodeType};
use serde::Serialize;

/// The side of a layer whose record has no size.
const UNSIZED_LAYER_SIDE: f64 = 100.0;

/// A skew smaller than this, in degrees, is the noise of a file's 32-bit transform.
const SKEW_TOLERANCE_DEGREES: f64 = 1e-3;

/// The steepest lean the scene graph holds: a layer cannot be drawn edge on.
const MAX_SKEW: f64 = 89.0;

const ROTATION_TOLERANCE_DEGREES: f64 = 1e-9;

#[derive(Debug, Clone, Copy, PartialEq, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct Placement {
    pub x: f64,
    pub y: f64,
    pub width: f64,
    pub height: f64,
    pub rotation: f64,
    pub skew: f64,
    pub flip_x: bool,
    pub flip_y: bool,
}

fn side(value: Option<f64>) -> f64 {
    value.map_or(UNSIZED_LAYER_SIDE, finite_or_zero)
}

fn finite_or_zero(value: f64) -> f64 {
    if value.is_finite() { value } else { 0.0 }
}

/// A 2D affine transform's rows, without its last.
type Rows = [[f64; 3]; 2];

fn multiply(a: Rows, b: Rows) -> Rows {
    a.map(|[x, y, offset]| {
        [
            x * b[0][0] + y * b[1][0],
            x * b[0][1] + y * b[1][1],
            x * b[0][2] + y * b[1][2] + offset,
        ]
    })
}

fn rotated(radians: f64, (x, y): (f64, f64)) -> Rows {
    let (sin, cos) = radians.sin_cos();
    [
        [cos, -sin, sin * y + (1.0 - cos) * x],
        [sin, cos, -sin * x + (1.0 - cos) * y],
    ]
}

/// Leans the y axis about `pivot`, keeping both axes' length as Figma does.
fn skewed(radians: f64, (_, y): (f64, f64)) -> Rows {
    let (sin, cos) = radians.sin_cos();
    [[1.0, sin, -sin * y], [0.0, cos, (1.0 - cos) * y]]
}

/// The skew left in a turned and mirrored y axis once its mirror and its turn are taken off.
fn skew_of_axis((x, y): (f64, f64), turn: f64) -> f64 {
    let (sin, cos) = turn.sin_cos();
    let skew = (cos * x + sin * y).atan2(cos * y - sin * x).to_degrees();
    if skew.abs() < SKEW_TOLERANCE_DEGREES {
        return 0.0;
    }
    skew.clamp(-MAX_SKEW, MAX_SKEW)
}

impl Placement {
    pub(super) fn of(record: &NodeChange) -> Self {
        let size = record.size();
        let transform = record.transform();
        let unturned = Self {
            x: transform.map_or(0.0, |transform| finite_or_zero(transform.m02)),
            y: transform.map_or(0.0, |transform| finite_or_zero(transform.m12)),
            width: side(size.map(|size| size.x)),
            height: side(size.map(|size| size.y)),
            rotation: 0.0,
            skew: 0.0,
            flip_x: false,
            flip_y: false,
        };
        match transform {
            Some(transform) if has_finite_axes(transform) => {
                unturned.turned(transform, record.r#type() == Some(&NodeType::Line))
            }
            _ => unturned,
        }
    }

    /// This placement with the turn, skew, and mirror `transform`'s axes hold, and the position
    /// that draws the layer where the transform does.
    fn turned(self, transform: &Matrix, line: bool) -> Self {
        let Matrix {
            m00, m01, m10, m11, ..
        } = *transform;
        // A `.fig` transform says only whether a layer is mirrored, which reads as a horizontal
        // flip.
        let flip_x = m00 * m11 - m01 * m10 < 0.0;
        let mirror = if flip_x { -1.0 } else { 1.0 };
        let turn = m10.atan2(mirror * m00);
        let skew = skew_of_axis((mirror * m01, m11), turn);
        let mut rotation = turn.to_degrees();
        if rotation.abs() < ROTATION_TOLERANCE_DEGREES {
            rotation = 0.0;
        }

        // Where the layer's own matrix takes its origin when it is placed at 0, 0. A line turns
        // about its start, any other layer about its center.
        let pivot = if line {
            (0.0, 0.0)
        } else {
            (self.width / 2.0, self.height / 2.0)
        };
        let mut matrix = [
            [mirror, 0.0, if flip_x { self.width } else { 0.0 }],
            [0.0, 1.0, 0.0],
        ];
        if rotation != 0.0 {
            matrix = multiply(matrix, rotated(rotation.to_radians(), pivot));
        }
        if skew != 0.0 {
            matrix = multiply(matrix, skewed(skew.to_radians(), pivot));
        }
        Self {
            x: self.x - matrix[0][2],
            y: self.y - matrix[1][2],
            rotation,
            skew,
            flip_x,
            ..self
        }
    }
}

fn has_finite_axes(transform: &Matrix) -> bool {
    [transform.m00, transform.m01, transform.m10, transform.m11]
        .iter()
        .all(|value| value.is_finite())
}

#[cfg(test)]
mod tests {
    use super::*;
    use open_pencil_fig::model::Vector;

    fn placed(transform: Matrix, size: Option<Vector>) -> Placement {
        let mut record = NodeChange::default();
        record.set_transform(Some(transform));
        record.set_size(size);
        Placement::of(&record)
    }

    const UPRIGHT: Matrix = Matrix {
        m00: 1.0,
        m01: 0.0,
        m02: 10.0,
        m10: 0.0,
        m11: 1.0,
        m12: 20.0,
    };

    #[test]
    fn places_a_layer_without_a_size() {
        let layer = placed(UPRIGHT, None);
        assert_eq!((layer.x, layer.y), (10.0, 20.0));
        assert_eq!((layer.width, layer.height), (100.0, 100.0));
    }

    #[test]
    fn keeps_the_position_of_a_transform_whose_axes_are_not_finite() {
        let layer = placed(
            Matrix {
                m00: f64::NAN,
                m12: f64::INFINITY,
                ..UPRIGHT
            },
            Some(Vector { x: 4.0, y: 2.0 }),
        );
        assert_eq!((layer.x, layer.y, layer.rotation), (10.0, 0.0, 0.0));
    }

    #[test]
    fn mirrors_a_layer_about_its_own_width() {
        let layer = placed(
            Matrix {
                m00: -1.0,
                ..UPRIGHT
            },
            Some(Vector { x: 4.0, y: 2.0 }),
        );
        assert!(layer.flip_x);
        assert_eq!((layer.x, layer.rotation), (6.0, 0.0));
    }

    #[test]
    fn turns_a_layer_about_its_center() {
        let layer = placed(
            Matrix {
                m00: 0.0,
                m01: -1.0,
                m10: 1.0,
                m11: 0.0,
                ..UPRIGHT
            },
            Some(Vector { x: 4.0, y: 2.0 }),
        );
        assert!((layer.rotation - 90.0).abs() < 1e-9);
        assert!((layer.x - 7.0).abs() < 1e-9 && (layer.y - 21.0).abs() < 1e-9);
    }
}
