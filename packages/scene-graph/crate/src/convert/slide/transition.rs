//! How a deck moves on from a slide, and the easing it moves along.

use open_pencil_fig::model::{
    InteractionType, NavigationType, NodeChange, PrototypeAction, PrototypeEvent, VariableData,
    VariableDataType,
};
use serde::Serialize;

use crate::records::{id_of, kiwi_name};
use crate::variables::{CubicBezier, Easing, EasingCurve, Id, Spring, SpringKind, easing_curve};

/// A record's names for the transitions a slide can have; any other interaction is not one.
const STYLES: [&str; 23] = [
    "NONE",
    "DISSOLVE",
    "SLIDE_FROM_LEFT",
    "SLIDE_FROM_RIGHT",
    "SLIDE_FROM_BOTTOM",
    "SLIDE_FROM_TOP",
    "PUSH_FROM_LEFT",
    "PUSH_FROM_RIGHT",
    "PUSH_FROM_BOTTOM",
    "PUSH_FROM_TOP",
    "MOVE_FROM_LEFT",
    "MOVE_FROM_RIGHT",
    "MOVE_FROM_TOP",
    "MOVE_FROM_BOTTOM",
    "SLIDE_OUT_TO_LEFT",
    "SLIDE_OUT_TO_RIGHT",
    "SLIDE_OUT_TO_TOP",
    "SLIDE_OUT_TO_BOTTOM",
    "MOVE_OUT_TO_LEFT",
    "MOVE_OUT_TO_RIGHT",
    "MOVE_OUT_TO_TOP",
    "MOVE_OUT_TO_BOTTOM",
    "SMART_ANIMATE",
];

/// What moves the deck on: a click, or `delay` seconds passing.
#[derive(Debug, Clone, PartialEq, Serialize)]
#[serde(
    tag = "type",
    rename_all = "SCREAMING_SNAKE_CASE",
    rename_all_fields = "camelCase"
)]
pub enum Timing {
    OnClick,
    AfterDelay {
        delay: f64,
        #[serde(skip_serializing_if = "Option::is_none")]
        delay_variable_id: Option<Id>,
    },
}

#[derive(Debug, Clone, PartialEq, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct Transition {
    pub style: String,
    /// In seconds.
    pub duration: f64,
    pub easing: Easing,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub duration_variable_id: Option<Id>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub easing_variable_id: Option<Id>,
    pub timing: Timing,
}

/// A number a record stored as a 32-bit float, as the shortest decimal that stores the same.
#[expect(
    clippy::cast_possible_truncation,
    clippy::float_cmp,
    reason = "the decimal must store as exactly the float the record holds"
)]
fn decimal(value: f64) -> f64 {
    let stored = value as f32;
    (0..9)
        .filter_map(|digits| format!("{:.*e}", digits, f64::from(stored)).parse().ok())
        .find(|decimal: &f64| *decimal as f32 == stored)
        .unwrap_or(value)
}

const fn curve(x1: f64, y1: f64, x2: f64, y2: f64) -> CubicBezier {
    CubicBezier { x1, y1, x2, y2 }
}

const fn spring(stiffness: f64, damping: f64) -> Spring {
    Spring {
        stiffness,
        damping,
        mass: 1.0,
        kind: None,
        platform: None,
    }
}

/// A preset with the numbers Figma writes beside it.
fn preset(easing: EasingCurve) -> Easing {
    let (bezier, spring) = match easing {
        EasingCurve::InCubic | EasingCurve::EaseIn => (Some(curve(0.42, 0.0, 1.0, 1.0)), None),
        EasingCurve::OutCubic => (Some(curve(0.0, 0.0, 0.58, 1.0)), None),
        EasingCurve::InoutCubic | EasingCurve::CustomCubic => {
            (Some(curve(0.42, 0.0, 0.58, 1.0)), None)
        }
        EasingCurve::Linear => (Some(curve(0.0, 0.0, 1.0, 1.0)), None),
        EasingCurve::InBackCubic => (Some(curve(0.3, -0.05, 0.7, -0.5)), None),
        EasingCurve::OutBackCubic => (Some(curve(0.45, 1.45, 0.8, 1.0)), None),
        EasingCurve::InoutBackCubic => (Some(curve(0.7, -0.4, 0.4, 1.4)), None),
        // A spring without a bounce: twice the root of its stiffness.
        EasingCurve::Spring | EasingCurve::CustomSpring => (None, Some(spring(100.0, 20.0))),
        EasingCurve::GentleSpring => (None, Some(spring(100.0, 15.0))),
        EasingCurve::SpringPresetOne => (None, Some(spring(300.0, 20.0))),
        EasingCurve::SpringPresetTwo => (None, Some(spring(600.0, 15.0))),
        EasingCurve::SpringPresetThree => (None, Some(spring(80.0, 20.0))),
        EasingCurve::Hold => (None, None),
    };
    Easing {
        easing,
        bezier,
        spring,
    }
}

/// An action's easing. A custom one keeps its numbers apart from its name: a curve's two control
/// points, or a spring's mass, stiffness, and damping.
fn easing(action: &PrototypeAction) -> Easing {
    let numbers: Vec<f64> = action
        .easing_function
        .iter()
        .flatten()
        .map(|number| decimal(*number))
        .collect();
    match (
        action.easing_type.as_ref().and_then(easing_curve),
        numbers.as_slice(),
    ) {
        (Some(EasingCurve::CustomCubic), [x1, y1, x2, y2, ..]) => Easing {
            easing: EasingCurve::CustomCubic,
            bezier: Some(curve(*x1, *y1, *x2, *y2)),
            spring: None,
        },
        (Some(EasingCurve::CustomSpring), [mass, stiffness, damping, ..]) => Easing {
            easing: EasingCurve::CustomSpring,
            bezier: None,
            spring: Some(Spring {
                stiffness: *stiffness,
                damping: *damping,
                mass: *mass,
                kind: Some(SpringKind::Physical),
                platform: None,
            }),
        },
        (None | Some(EasingCurve::CustomCubic | EasingCurve::CustomSpring), _) => {
            preset(EasingCurve::OutCubic)
        }
        (Some(named), _) => preset(named),
    }
}

/// The variable a field follows, if it names one.
fn followed(data: Option<&VariableData>) -> Option<Id> {
    let data = data.filter(|data| data.data_type == Some(VariableDataType::Alias))?;
    let alias = data.value.as_ref()?.alias.as_ref()?;
    alias.guid.as_ref().map(id_of)
}

fn timing(event: &PrototypeEvent) -> Option<Timing> {
    match event.interaction_type {
        Some(InteractionType::OnClick) => Some(Timing::OnClick),
        Some(InteractionType::AfterTimeout) => Some(Timing::AfterDelay {
            delay: decimal(event.transition_timeout.unwrap_or(0.0)),
            delay_variable_id: followed(event.transition_timeout_var.as_deref()),
        }),
        _ => None,
    }
}

/// The first of a slide's interactions that moves the deck on.
pub(super) fn transition(record: &NodeChange) -> Option<Transition> {
    record
        .prototype_interactions()?
        .iter()
        .filter(|interaction| interaction.is_deleted != Some(true))
        .find_map(|interaction| {
            let timing = timing(interaction.event.as_deref()?)?;
            let [action] = interaction.actions.as_deref()? else {
                return None;
            };
            if action.navigation_type != Some(NavigationType::Navigate) {
                return None;
            }
            let style = match kiwi_name(action.transition_type.as_ref()?) {
                instant if instant == "INSTANT_TRANSITION" => "NONE".to_owned(),
                style if STYLES.contains(&style.as_str()) => style,
                _ => return None,
            };
            Some(Transition {
                style,
                duration: decimal(action.transition_duration.unwrap_or(0.0)),
                easing: easing(action),
                duration_variable_id: followed(action.transition_duration_var.as_deref()),
                easing_variable_id: followed(action.easing_var.as_deref()),
                timing,
            })
        })
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    #[expect(clippy::float_cmp, reason = "the decimals are meant exactly")]
    fn reads_floats_as_the_decimals_they_were_written_from() {
        for value in [0.17_f32, 0.3, 1.0, 0.0, -0.05, 123.456] {
            let written: f64 = value.to_string().parse().unwrap();
            assert_eq!(decimal(f64::from(value)), written);
        }
    }
}
