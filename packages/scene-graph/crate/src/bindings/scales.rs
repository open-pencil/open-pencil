//! What a layer's bound numbers are multiplied by, which a layer keeps with its bindings so a later
//! change of a variable gives the same value (`numericVariableBindingScales` and
//! `effectBindingScales` in `packages/fig/src/node-change/variable/`).

use std::collections::HashMap;

use super::fields::Field;
use super::layers::Layer;

/// Figma writes an opacity bound to a number as a percentage; a layer keeps it as a fraction.
pub const OPACITY_UNIT: f64 = 0.01;

/// The scales a layer's place in its instances gives its bindings.
#[derive(Debug, Clone, PartialEq)]
pub struct Scales {
    /// The product of the scales of the instances the layer is inside, its own included.
    layout: f64,
    /// Whether it is an instance, whose component's lengths take its scale when they are bound.
    instance: bool,
    /// The unit each numeric binding declares, in the layer's place.
    units: HashMap<Field, f64>,
    /// The scale Figma saved into the constants of the effects' bindings.
    in_effects: f64,
}

/// What a field bound to a number is multiplied by where its lengths are at `scale`.
fn unit(field: Field, scale: f64) -> f64 {
    match field {
        Field::Opacity => OPACITY_UNIT,
        Field::Rotation => 1.0,
        _ => scale,
    }
}

impl Scales {
    pub(super) fn of(layer: &Layer) -> Self {
        let units = layer.units.iter().map(|(field, declared)| {
            let scales = declared.scales.iter();
            (
                *field,
                scales.fold(declared.unit, |unit, scale| unit * scale),
            )
        });
        Self {
            layout: layer.scales.iter().product(),
            instance: layer.instance,
            units: units.collect(),
            in_effects: layer.scale_in_effects,
        }
    }

    pub fn layout(&self) -> f64 {
        self.layout
    }

    /// The scale of a layer's own binding of `field`.
    pub fn binding(&self, field: Field) -> f64 {
        let declared = self.units.get(&field).copied();
        declared.unwrap_or_else(|| unit(field, self.layout))
    }

    /// The scale of an effect's binding whose constant is `constant`.
    pub fn effect(&self, constant: f64) -> f64 {
        constant / self.in_effects
    }

    /// The scales a field bound on the layer later takes, without those that change nothing.
    pub fn assignments(&self) -> impl Iterator<Item = (Field, f64)> {
        let scaled = self.instance && self.layout.to_bits() != 1.0_f64.to_bits();
        let fields = Field::NUMERIC.into_iter().filter(move |_| scaled);
        fields
            .map(|field| (field, unit(field, self.layout)))
            .filter(|(_, scale)| scale.to_bits() != 1.0_f64.to_bits())
    }
}
