//! The variables a record binds its fields, paints, and effects to, as the reader reads them
//! from its consumption maps and paints (`extractBoundVariables` in
//! `packages/fig/src/node-change/`).

use open_pencil_fig::model::{
    Effect, ExpressionFunction, NodeChange, VariableData, VariableDataMapEntry, VariableDataType,
    VariableField, VariableResolvedDataType,
};

use super::fields::{EffectProperty, Field, PaintList, Target};
use crate::records::{DataType, data_type, id_of, is_modeled_effect, is_shadow};
use crate::variables::Id;
use crate::variables::formula::MAX_FORMULA_DEPTH;

/// One binding: the variable a target takes its value from, and the constant it is multiplied
/// by, as Figma writes a binding scaled with an instance.
#[derive(Debug, Clone, PartialEq)]
pub struct Binding {
    pub target: Target,
    pub variable: Id,
    pub multiplier: f64,
}

/// How far a multiplier saved as a 32-bit float may be from 1 and still be it.
const UNIT_TOLERANCE: f64 = 1e-6;

/// Whether a multiplier leaves the value as it is.
pub fn is_unit(multiplier: f64) -> bool {
    (multiplier - 1.0).abs() <= UNIT_TOLERANCE
}

/// A record's bindings, one per target, in the order they were last set.
#[derive(Debug, Clone, Default, PartialEq)]
pub struct Bindings(Vec<Binding>);

impl Bindings {
    /// Binds a target, replacing what bound it before.
    fn set(&mut self, binding: Binding) {
        self.clear(binding.target);
        self.0.push(binding);
    }

    fn clear(&mut self, target: Target) {
        self.0.retain(|known| known.target != target);
    }

    pub fn iter(&self) -> impl Iterator<Item = &Binding> {
        self.0.iter()
    }
}

impl<'a> IntoIterator for &'a Bindings {
    type Item = &'a Binding;
    type IntoIter = std::slice::Iter<'a, Binding>;

    fn into_iter(self) -> Self::IntoIter {
        self.0.iter()
    }
}

impl IntoIterator for Bindings {
    type Item = Binding;
    type IntoIter = std::vec::IntoIter<Binding>;

    fn into_iter(self) -> Self::IntoIter {
        self.0.into_iter()
    }
}

/// A record's consumption entries, its legacy map's then its parameter map's, each field once
/// with the last entry for it (`variableConsumptionEntries`).
pub fn consumption_entries(record: &NodeChange) -> Vec<&VariableDataMapEntry> {
    let mut unkeyed = Vec::new();
    let mut keyed: Vec<(&VariableField, &VariableDataMapEntry)> = Vec::new();
    let maps = [
        record.variable_consumption_map(),
        record.parameter_consumption_map(),
    ];
    for entry in maps
        .into_iter()
        .flatten()
        .flat_map(|map| map.entries.iter().flatten())
    {
        match &entry.variable_field {
            Some(field) => match keyed.iter_mut().find(|(known, _)| *known == field) {
                Some((_, kept)) => *kept = entry,
                None => keyed.push((field, entry)),
            },
            None => unkeyed.push(entry),
        }
    }
    unkeyed.extend(keyed.into_iter().map(|(_, entry)| entry));
    unkeyed
}

/// The layer field an entry binds, if a layer's table names it.
fn entry_field(entry: &VariableDataMapEntry) -> Option<Field> {
    Field::from_kiwi(entry.variable_field.as_ref()?)
}

/// A constant times at most one variable, the only bindings the reader decodes exactly.
struct Linear {
    multiplier: f64,
    /// The variable, by its GUID where the reference has one.
    reference: Option<Option<Id>>,
}

impl Linear {
    fn alias(alias: &open_pencil_fig::model::VariableID) -> Self {
        Self {
            multiplier: 1.0,
            reference: Some(alias.guid.as_ref().map(id_of)),
        }
    }
}

/// A binding's value as a constant times a variable: an alias, a number, a product of them, or
/// an alias Figma turns into text or tests for visibility; `Err` for anything else
/// (`linearVariableExpression`).
fn linear(data: &VariableData, depth: usize) -> Result<Option<Linear>, ()> {
    if depth > MAX_FORMULA_DEPTH {
        return Err(());
    }
    let value = data.value.as_deref();
    let expression = value.and_then(|value| value.expression_value.as_deref());
    if data_type(data) == DataType::Expression && expression.is_none() {
        return Err(());
    }
    let Some(value) = value else {
        return Ok(None);
    };
    if let Some(alias) = value.alias.as_deref() {
        return Ok(Some(Linear::alias(alias)));
    }
    if let Some(number) = value.float_value.filter(|number| number.is_finite()) {
        return Ok(Some(Linear {
            multiplier: number,
            reference: None,
        }));
    }
    // Figma wraps the variable a face is bound to, by the style's name or by its weight.
    if let Some(face) = value.font_style_value.as_deref() {
        let bound = face.as_string.as_deref().or(face.as_float.as_deref());
        return bound.map_or(Ok(None), |bound| linear(bound, depth + 1));
    }
    let Some(expression) = expression else {
        return Ok(None);
    };
    let arguments = expression
        .expression_arguments
        .as_deref()
        .unwrap_or_default();
    match (&expression.expression_function, arguments) {
        // An animated field binds what it holds between its keyframes, the first argument.
        (Some(ExpressionFunction::Keyframe), _) => match arguments.first() {
            Some(still) => linear(still, depth + 1),
            None => Ok(None),
        },
        // Figma binds a number or boolean to text content as its text, and a boolean or text to
        // visibility as its truth: the variable itself, converted as the binding resolves.
        (Some(ExpressionFunction::Stringify | ExpressionFunction::IsTruthy), [only]) => only
            .value
            .as_ref()
            .and_then(|value| value.alias.as_deref())
            .map(|alias| Some(Linear::alias(alias)))
            .ok_or(()),
        (Some(ExpressionFunction::Multiply), [_, ..]) => {
            let mut product = Linear {
                multiplier: 1.0,
                reference: None,
            };
            for argument in arguments {
                let term = linear(argument, depth + 1)?.ok_or(())?;
                if product.reference.is_some() && term.reference.is_some() {
                    return Err(());
                }
                product.multiplier *= term.multiplier;
                if term.reference.is_some() {
                    product.reference = term.reference;
                }
            }
            if product.multiplier.is_finite() {
                Ok(Some(product))
            } else {
                Err(())
            }
        }
        _ => Err(()),
    }
}

/// Whether an entry carries a variable reference; one that does not clears what bound its field.
pub fn names_variable(entry: &VariableDataMapEntry) -> bool {
    let Some(data) = entry.variable_data.as_deref() else {
        return false;
    };
    if data.data_type == Some(VariableDataType::FontStyle) {
        let face = data
            .value
            .as_ref()
            .and_then(|value| value.font_style_value.as_ref());
        return face.is_some_and(|face| {
            [&face.as_string, &face.as_float]
                .into_iter()
                .flatten()
                .any(|bound| bound.data_type == Some(VariableDataType::Alias))
        });
    }
    matches!(data_type(data), DataType::Alias | DataType::Expression)
}

/// Whether a `FONT_STYLE` entry binds a weight, a number, rather than a style's name.
pub fn binds_weight(entry: &VariableDataMapEntry) -> bool {
    entry.variable_field == Some(VariableField::FontStyle)
        && entry.variable_data.as_deref().is_some_and(|data| {
            let face = data
                .value
                .as_ref()
                .and_then(|value| value.font_style_value.as_ref());
            data.resolved_data_type == Some(VariableResolvedDataType::Float)
                || face.is_some_and(|face| face.as_float.is_some())
        })
}

/// The variable a binding names by GUID, if it decodes to one.
pub fn named_variable(data: &VariableData) -> Option<Id> {
    linear(data, 0).ok()??.reference?
}

/// The field an entry binds and the variable it names, if it names one by GUID
/// (`resolveVariableConsumptionEntry`). An entry the reader cannot decode binds nothing.
pub fn entry_binding(entry: &VariableDataMapEntry) -> Option<Binding> {
    let field = entry_field(entry)?;
    let linear = linear(entry.variable_data.as_deref()?, 0).ok()??;
    Some(Binding {
        target: Target::Field(field),
        variable: linear.reference??,
        multiplier: linear.multiplier,
    })
}

/// What a field holds when nothing animates it (`staticVariableData`).
fn still(data: &VariableData) -> Option<&VariableData> {
    let expression = data
        .value
        .as_ref()
        .and_then(|value| value.expression_value.as_ref())
        .filter(|expression| expression.expression_function == Some(ExpressionFunction::Keyframe));
    match expression {
        Some(animated) => animated.expression_arguments.as_ref()?.first(),
        None => Some(data),
    }
}

/// The variable an alias of a paint names by GUID.
fn alias_of(data: Option<&VariableData>) -> Option<Id> {
    let alias = still(data?)?.value.as_ref()?.alias.as_ref()?;
    Some(id_of(alias.guid.as_ref()?))
}

/// The variable an effect's property takes its value from, and the constant it is multiplied by.
fn effect_variable(effect: &Effect, property: EffectProperty) -> Option<(Id, f64)> {
    let linear = effect_linear(effect, property)?;
    Some((linear.reference??, linear.multiplier))
}

fn effect_linear(effect: &Effect, property: EffectProperty) -> Option<Linear> {
    let data = match property {
        EffectProperty::Color => &effect.color_var,
        EffectProperty::Radius => &effect.radius_var,
        EffectProperty::Spread => &effect.spread_var,
        EffectProperty::OffsetX => &effect.x_var,
        EffectProperty::OffsetY => &effect.y_var,
    };
    linear(data.as_deref()?, 0).ok()?
}

/// What an instance's claim binds or unbinds on a layer, whichever variable it names and whether
/// or not the file has it: the bindings its owner then keeps (`recordVariableBindingClaims`,
/// `recordPaintBindingClaims`, and `recordEffectBindingClaims`).
pub fn claimed_targets(claim: &NodeChange) -> Vec<Target> {
    let entries = consumption_entries(claim).into_iter();
    let mut targets: Vec<Target> = entries
        .filter(|entry| entry.variable_data.is_none() || names_variable(entry))
        .filter_map(entry_field)
        .map(Target::Field)
        .collect();
    for list in PaintList::ALL {
        for (index, paint) in list.of(claim).into_iter().flatten().enumerate() {
            let value = paint
                .color_var
                .as_ref()
                .and_then(|data| data.value.as_ref());
            if value.is_some_and(|value| value.alias.is_some()) {
                targets.push(Target::Paint { list, index });
            }
        }
    }
    for (index, effect) in modeled_effects(claim).enumerate() {
        for property in EffectProperty::ALL {
            if effect_linear(effect, property).is_some_and(|linear| linear.reference.is_some()) {
                targets.push(Target::Effect { index, property });
            }
        }
    }
    targets
}

/// A record's effects of the kinds the scene graph has.
fn modeled_effects(record: &NodeChange) -> impl Iterator<Item = &Effect> {
    let effects = record.effects().into_iter().flatten();
    effects.filter(|effect| is_modeled_effect(effect.r#type.as_ref()))
}

/// The variables a record binds its fields, paints, and effects to. A later entry for a field
/// replaces an earlier one, and an entry naming no variable clears it.
pub fn bindings(record: &NodeChange) -> Bindings {
    let mut bindings = Bindings::default();
    for entry in consumption_entries(record) {
        if let Some(binding) = entry_binding(entry) {
            bindings.set(binding);
        } else if let Some(field) = entry_field(entry)
            && !names_variable(entry)
        {
            bindings.clear(Target::Field(field));
        }
    }
    for list in PaintList::ALL {
        for (index, paint) in list.of(record).into_iter().flatten().enumerate() {
            if let Some(variable) = alias_of(paint.color_var.as_deref()) {
                bindings.set(Binding {
                    target: Target::Paint { list, index },
                    variable,
                    multiplier: 1.0,
                });
            }
        }
    }
    // Effects bind by their index among the effects the scene graph models; a shadow binds
    // every property, any other effect its radius (`effectBindingsFromKiwi`).
    for (index, effect) in modeled_effects(record).enumerate() {
        for property in EffectProperty::ALL {
            if property != EffectProperty::Radius && !is_shadow(effect.r#type.as_ref()) {
                continue;
            }
            if let Some((variable, multiplier)) = effect_variable(effect, property) {
                bindings.set(Binding {
                    target: Target::Effect { index, property },
                    variable,
                    multiplier,
                });
            }
        }
    }
    bindings
}

/// The text fields a text style's record binds: those a layer's table names, and its weight,
/// which `FONT_STYLE` binds when it names a number variable (`textStyleBoundVariables`).
pub fn text_style_bindings(style: &NodeChange) -> Bindings {
    let mut found = bindings(style);
    for entry in consumption_entries(style) {
        let Some(data) = entry.variable_data.as_deref() else {
            continue;
        };
        if !binds_weight(entry) {
            continue;
        }
        found.clear(Target::Field(Field::FontStyle));
        if let Some(variable) = named_variable(data) {
            found.set(Binding {
                target: Target::Field(Field::FontWeight),
                variable,
                multiplier: 1.0,
            });
        }
    }
    found.0.retain(|binding| {
        matches!(
            binding.target,
            Target::Field(
                Field::FontFamily
                    | Field::FontStyle
                    | Field::FontWeight
                    | Field::FontSize
                    | Field::LineHeight
                    | Field::LetterSpacing
            )
        )
    });
    found
}

/// The units each numeric binding a record declares records: its multiplier, opacity as a
/// fraction of a percentage, and, where the record writes an expression, the record's own
/// scale undone, since Figma writes expressions in placed units (`declareVariableBindingUnits`).
pub fn declared_units(record: &NodeChange, own_scale: f64) -> Vec<(Field, f64)> {
    let mut units: Vec<(Field, f64)> = Vec::new();
    for entry in consumption_entries(record) {
        let Some(field) = entry_field(entry) else {
            continue;
        };
        let data = entry.variable_data.as_deref();
        let multiplier = data
            .and_then(|data| linear(data, 0).ok().flatten())
            .filter(|linear| linear.reference.is_some())
            .map_or(1.0, |linear| linear.multiplier);
        let unit = if field == Field::Opacity { 0.01 } else { 1.0 };
        let placed = data
            .and_then(|data| data.value.as_ref())
            .is_some_and(|value| value.expression_value.is_some())
            && !matches!(field, Field::Opacity | Field::Rotation);
        let scale = multiplier * unit / if placed { own_scale } else { 1.0 };
        match units.iter_mut().find(|(known, _)| *known == field) {
            Some((_, known)) => *known = scale,
            None => units.push((field, scale)),
        }
    }
    units
}
