//! Easings: a curve or a spring, and how a record saves one
//! (`packages/fig/src/node-change/variable/easing.ts`).

use open_pencil_fig::model::{self, EasingData, EasingType, SpringType};
use serde::Serialize;
use serde_with::skip_serializing_none;

use crate::records::finite;

/// The curves and springs an easing can be, by the names `.fig` files give them.
#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize)]
#[serde(rename_all = "SCREAMING_SNAKE_CASE")]
pub enum EasingCurve {
    InCubic,
    OutCubic,
    InoutCubic,
    Linear,
    InBackCubic,
    OutBackCubic,
    InoutBackCubic,
    CustomCubic,
    Spring,
    GentleSpring,
    CustomSpring,
    SpringPresetOne,
    SpringPresetTwo,
    SpringPresetThree,
    Hold,
    EaseIn,
}

/// A CSS `cubic-bezier()`: the two control points between (0, 0) and (1, 1).
#[derive(Debug, Clone, Copy, PartialEq, Serialize)]
pub struct CubicBezier {
    pub x1: f64,
    pub y1: f64,
    pub x2: f64,
    pub y2: f64,
}

/// How a spring is edited: by its bounce, or by its three numbers.
#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize)]
#[serde(rename_all = "SCREAMING_SNAKE_CASE")]
pub enum SpringKind {
    Normalized,
    Physical,
}

/// The platform whose meaning a physical spring's numbers have.
#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize)]
#[serde(rename_all = "SCREAMING_SNAKE_CASE")]
pub enum SpringPlatform {
    IosWeb,
    Android,
}

/// A spring as its physics.
#[derive(Debug, Clone, Copy, PartialEq, Serialize)]
pub struct Spring {
    pub stiffness: f64,
    pub damping: f64,
    pub mass: f64,
    #[serde(rename = "type", skip_serializing_if = "Option::is_none")]
    pub kind: Option<SpringKind>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub platform: Option<SpringPlatform>,
}

/// An EASING variable's value: a curve or spring, and the numbers it holds as a file saves them.
#[skip_serializing_none]
#[derive(Debug, Clone, Copy, PartialEq, Serialize)]
pub struct Easing {
    pub easing: EasingCurve,
    pub bezier: Option<CubicBezier>,
    pub spring: Option<Spring>,
}

/// The curve or spring a record names, or `None` for one this version does not know.
pub(crate) fn easing_curve(name: &EasingType) -> Option<EasingCurve> {
    Some(match name {
        EasingType::InCubic => EasingCurve::InCubic,
        EasingType::OutCubic => EasingCurve::OutCubic,
        EasingType::InoutCubic => EasingCurve::InoutCubic,
        EasingType::Linear => EasingCurve::Linear,
        EasingType::InBackCubic => EasingCurve::InBackCubic,
        EasingType::OutBackCubic => EasingCurve::OutBackCubic,
        EasingType::InoutBackCubic => EasingCurve::InoutBackCubic,
        EasingType::CustomCubic => EasingCurve::CustomCubic,
        EasingType::Spring => EasingCurve::Spring,
        EasingType::GentleSpring => EasingCurve::GentleSpring,
        EasingType::CustomSpring => EasingCurve::CustomSpring,
        EasingType::SpringPresetOne => EasingCurve::SpringPresetOne,
        EasingType::SpringPresetTwo => EasingCurve::SpringPresetTwo,
        EasingType::SpringPresetThree => EasingCurve::SpringPresetThree,
        EasingType::Hold => EasingCurve::Hold,
        EasingType::EaseIn => EasingCurve::EaseIn,
        EasingType::Unlisted(_) => return None,
    })
}

/// The easing a record holds, or `None` for one with a curve, a spring, or a number the scene graph
/// refuses.
pub(super) fn easing(data: &EasingData) -> Option<Easing> {
    let coordinate = |value: Option<f64>| finite(Some(value.unwrap_or(0.0)));
    let curve = easing_curve(data.easing_type.as_ref()?)?;
    let value = data.easing_value.as_deref();
    let bezier = match value.and_then(|value| value.bezier_easing.as_deref()) {
        Some(bezier) => Some(CubicBezier {
            x1: coordinate(bezier.p1x)?,
            y1: coordinate(bezier.p1y)?,
            x2: coordinate(bezier.p2x)?,
            y2: coordinate(bezier.p2y)?,
        }),
        None => None,
    };
    let spring = match value.and_then(|value| value.spring_easing.as_deref()) {
        Some(spring) => {
            let strength = |value| coordinate(value).filter(|value| *value >= 0.0);
            // The mass of every spring Figma writes; a record that leaves it out has this one.
            let mass = finite(Some(spring.mass.unwrap_or(1.0))).filter(|mass| *mass > 0.0)?;
            Some(Spring {
                stiffness: strength(spring.stiffness)?,
                damping: strength(spring.damping)?,
                mass,
                kind: match &spring.spring_type {
                    None => None,
                    Some(SpringType::Normalized) => Some(SpringKind::Normalized),
                    Some(SpringType::Physical) => Some(SpringKind::Physical),
                    Some(SpringType::Unlisted(_)) => return None,
                },
                platform: match &spring.spring_platform {
                    None => None,
                    Some(model::SpringPlatform::IosWeb) => Some(SpringPlatform::IosWeb),
                    Some(model::SpringPlatform::Android) => Some(SpringPlatform::Android),
                    Some(model::SpringPlatform::Unlisted(_)) => return None,
                },
            })
        }
        None => None,
    };
    Some(Easing {
        easing: curve,
        bezier,
        spring,
    })
}
