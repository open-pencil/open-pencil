//! How a layer turns out of the plane, and the space it gives the layers in it
//! (`packages/fig/src/node-change/transform3d.ts`).

use std::f64::consts::PI;

use open_pencil_fig::model::{
    FixedOrderTransform3d, Matrix4f, NodeChange, Number, NumberUnits, TransformFn, TransformFnType,
    TransformSchemaType,
};
use serde::Serialize;

use crate::records::{finite, finite_or_zero};

/// The perspective of a container that has none.
const NO_PERSPECTIVE: f64 = -1.0;

#[derive(Debug, Clone, PartialEq, Serialize)]
#[serde(
    tag = "type",
    rename_all = "SCREAMING_SNAKE_CASE",
    rename_all_fields = "camelCase"
)]
pub enum Turn {
    /// A move in depth, then a turn about each axis in degrees.
    FixedOrder {
        translate_z: f64,
        rotate_x: f64,
        rotate_y: f64,
        rotate_z: f64,
    },
    /// Functions in the order CSS lists them.
    Freeform { functions: Vec<TurnFunction> },
}

/// One function of a freeform turn, as the CSS function of the same name.
#[derive(Debug, Clone, PartialEq, Serialize)]
#[serde(tag = "type")]
pub enum TurnFunction {
    /// Row by row.
    #[serde(rename = "MATRIX_3D")]
    Matrix3d { matrix: [f64; 16] },
    #[serde(rename = "PERSPECTIVE")]
    Perspective { distance: f64 },
    #[serde(rename = "TRANSLATE_Z")]
    TranslateZ { offset: f64 },
    #[serde(rename = "ROTATE_X")]
    RotateX { angle: f64 },
    #[serde(rename = "ROTATE_Y")]
    RotateY { angle: f64 },
    #[serde(rename = "ROTATE_Z")]
    RotateZ { angle: f64 },
}

#[derive(Debug, Clone, PartialEq, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct Transform3d {
    #[serde(flatten)]
    pub turn: Turn,
    pub backface_visible: bool,
    pub visible: bool,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize)]
#[serde(rename_all = "SCREAMING_SNAKE_CASE")]
pub enum OriginUnit {
    Percent,
    Pixels,
}

#[derive(Debug, Clone, PartialEq, Serialize)]
pub struct OriginAxis {
    pub unit: OriginUnit,
    pub value: f64,
}

#[derive(Debug, Clone, PartialEq, Serialize)]
pub struct Origin {
    pub x: OriginAxis,
    pub y: OriginAxis,
}

#[derive(Debug, Clone, PartialEq, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct Scene3d {
    /// Below zero there is none.
    pub perspective: f64,
    pub perspective_origin: Option<Origin>,
    pub preserve3d: bool,
    pub visible: bool,
}

/// What a layer's record says of its depth; few layers have any.
#[derive(Debug, Clone, Default, PartialEq, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct Depth {
    pub transform3d: Option<Box<Transform3d>>,
    pub transform_origin: Option<Box<Origin>>,
    pub scene3d: Option<Box<Scene3d>>,
}

/// Degrees, by the reader's own product so both round the same way.
fn degrees(radians: Option<f64>) -> f64 {
    finite_or_zero(radians) * 180.0 / PI
}

/// A matrix row by row, its cells that are not finite as the identity's.
fn matrix(matrix: &Matrix4f) -> [f64; 16] {
    let cells = [
        matrix.m00, matrix.m01, matrix.m02, matrix.m03, matrix.m10, matrix.m11, matrix.m12,
        matrix.m13, matrix.m20, matrix.m21, matrix.m22, matrix.m23, matrix.m30, matrix.m31,
        matrix.m32, matrix.m33,
    ];
    std::array::from_fn(|index| finite(Some(cells[index])).unwrap_or(IDENTITY[index]))
}

const IDENTITY: [f64; 16] = [
    1.0, 0.0, 0.0, 0.0, 0.0, 1.0, 0.0, 0.0, 0.0, 0.0, 1.0, 0.0, 0.0, 0.0, 0.0, 1.0,
];

fn turn_function(function: &TransformFn) -> Option<TurnFunction> {
    let value = function.value.as_deref();
    let angle = || degrees(value.and_then(|value| value.rotate_angle));
    Some(match function.r#type.as_ref()? {
        TransformFnType::Matrix3d => TurnFunction::Matrix3d {
            matrix: value
                .and_then(|value| value.matrix3d.as_ref())
                .map_or(IDENTITY, matrix),
        },
        TransformFnType::Perspective => TurnFunction::Perspective {
            distance: finite_or_zero(value.and_then(|value| value.perspective)),
        },
        TransformFnType::TranslateZ => TurnFunction::TranslateZ {
            offset: finite_or_zero(value.and_then(|value| value.translate_value)),
        },
        TransformFnType::RotateX => TurnFunction::RotateX { angle: angle() },
        TransformFnType::RotateY => TurnFunction::RotateY { angle: angle() },
        TransformFnType::RotateZ => TurnFunction::RotateZ { angle: angle() },
        _ => return None,
    })
}

fn transform3d(record: &NodeChange) -> Option<Transform3d> {
    let transform = record.transform3d()?;
    let value = transform.value.as_deref();
    let turn = match transform.r#type.as_ref()? {
        TransformSchemaType::FixedOrder => {
            let fixed = value.and_then(|value| value.fixed_order_transform3d.as_deref());
            let of = |field: fn(&FixedOrderTransform3d) -> Option<f64>| fixed.and_then(field);
            Turn::FixedOrder {
                translate_z: finite_or_zero(of(|fixed| fixed.translate_z)),
                rotate_x: degrees(of(|fixed| fixed.rotate_x)),
                rotate_y: degrees(of(|fixed| fixed.rotate_y)),
                rotate_z: degrees(of(|fixed| fixed.rotate_z)),
            }
        }
        TransformSchemaType::Freeform => Turn::Freeform {
            functions: value
                .and_then(|value| value.transform_functions.as_ref())
                .into_iter()
                .flatten()
                .filter_map(turn_function)
                .collect(),
        },
        _ => return None,
    };
    Some(Transform3d {
        turn,
        backface_visible: transform.backface_hidden != Some(true),
        visible: transform.visible != Some(false),
    })
}

/// An axis of an origin: one without a unit is the centre, whatever its number.
fn axis(number: Option<&Number>) -> OriginAxis {
    let unit = match number.map(|number| &number.units) {
        Some(NumberUnits::Pixels) => OriginUnit::Pixels,
        Some(NumberUnits::Percent) => OriginUnit::Percent,
        _ => {
            return OriginAxis {
                unit: OriginUnit::Percent,
                value: 50.0,
            };
        }
    };
    OriginAxis {
        unit,
        value: finite_or_zero(number.map(|number| number.value)),
    }
}

/// An origin, or `None` for the centre.
fn origin(x: Option<&Number>, y: Option<&Number>) -> Option<Origin> {
    let origin = Origin {
        x: axis(x),
        y: axis(y),
    };
    let centred = axis(None);
    (origin.x != centred || origin.y != centred).then_some(origin)
}

/// A container's scene, or `None` for one that changes nothing.
fn scene3d(record: &NodeChange) -> Option<Scene3d> {
    let scene = record.scene3d()?;
    let perspective_origin = scene
        .perspective_origin
        .as_ref()
        .and_then(|at| origin(Some(&at.x), Some(&at.y)));
    let scene = Scene3d {
        perspective: finite(scene.perspective).unwrap_or(NO_PERSPECTIVE),
        perspective_origin,
        preserve3d: scene.preserve3d == Some(true),
        visible: scene.visible != Some(false),
    };
    let plain = scene.perspective < 0.0
        && !scene.preserve3d
        && scene.visible
        && scene.perspective_origin.is_none();
    (!plain).then_some(scene)
}

impl Depth {
    pub(super) fn of(record: &NodeChange) -> Self {
        Self {
            transform3d: transform3d(record).map(Box::new),
            transform_origin: record
                .transform_origin()
                .and_then(|at| origin(at.x.as_ref(), at.y.as_ref()))
                .map(Box::new),
            scene3d: scene3d(record).map(Box::new),
        }
    }
}
