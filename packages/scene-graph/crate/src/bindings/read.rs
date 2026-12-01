//! The variables a record binds its fields and paints to, as the reader reads them from its
//! consumption maps and paints (`extractBoundVariables` in `packages/fig/src/node-change/`).

use open_pencil_fig::model::{NodeChange, VariableData, VariableDataMapEntry};

use super::fields::{EffectProperty, Field, PaintList, Target};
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

/// The name a schema gives an enum member, as the file writes it.
fn name_of(value: &impl serde::Serialize) -> String {
    match serde_json::to_value(value) {
        Ok(serde_json::Value::String(name)) => name,
        _ => String::new(),
    }
}

fn guid_id(guid: &open_pencil_fig::model::GUID) -> Id {
    open_pencil_fig::index::guid_string(u64::from(guid.session_id) << 32 | u64::from(guid.local_id))
}

/// A record's consumption entries, its legacy map's then its parameter map's, each field once
/// with the last entry for it (`variableConsumptionEntries`).
pub fn consumption_entries(record: &NodeChange) -> Vec<&VariableDataMapEntry> {
    let mut unkeyed = Vec::new();
    let mut keyed: Vec<(String, &VariableDataMapEntry)> = Vec::new();
    for map in [
        record.variable_consumption_map(),
        record.parameter_consumption_map(),
    ]
    .into_iter()
    .flatten()
    {
        for entry in map.entries.iter().flatten() {
            match &entry.variable_field {
                Some(field) => {
                    let field = name_of(field);
                    match keyed.iter_mut().find(|(known, _)| *known == field) {
                        Some((_, kept)) => *kept = entry,
                        None => keyed.push((field, entry)),
                    }
                }
                None => unkeyed.push(entry),
            }
        }
    }
    unkeyed.extend(keyed.into_iter().map(|(_, entry)| entry));
    unkeyed
}

/// A constant times at most one variable, the only bindings the reader decodes exactly.
struct Linear {
    multiplier: f64,
    /// The variable, by its GUID where the reference has one.
    reference: Option<Option<Id>>,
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
    if data
        .data_type
        .as_ref()
        .is_some_and(|ty| name_of(ty) == "EXPRESSION")
        && expression.is_none()
    {
        return Err(());
    }
    let Some(value) = value else {
        return Ok(None);
    };
    if let Some(alias) = value.alias.as_deref() {
        return Ok(Some(Linear {
            multiplier: 1.0,
            reference: Some(alias.guid.as_ref().map(guid_id)),
        }));
    }
    if let Some(number) = value.float_value.filter(|number| number.is_finite()) {
        return Ok(Some(Linear {
            multiplier: number,
            reference: None,
        }));
    }
    let Some(expression) = expression else {
        return Ok(None);
    };
    let function = expression
        .expression_function
        .as_ref()
        .map(name_of)
        .unwrap_or_default();
    let arguments = expression
        .expression_arguments
        .as_deref()
        .unwrap_or_default();
    match function.as_str() {
        // Figma binds a number or boolean to text content as its text, and a boolean or text to
        // visibility as its truth: the variable itself, converted as the binding resolves.
        "STRINGIFY" | "IS_TRUTHY" => match arguments {
            [only] => match only.value.as_ref().and_then(|value| value.alias.as_deref()) {
                Some(alias) => Ok(Some(Linear {
                    multiplier: 1.0,
                    reference: Some(alias.guid.as_ref().map(guid_id)),
                })),
                None => Err(()),
            },
            _ => Err(()),
        },
        "MULTIPLY" if !arguments.is_empty() => {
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

/// The field an entry binds and the variable it names, if it names one by GUID
/// (`resolveVariableConsumptionEntry`). An entry the reader cannot decode binds nothing.
fn entry_binding(entry: &VariableDataMapEntry) -> Option<Binding> {
    let field = Field::from_kiwi(&name_of(entry.variable_field.as_ref()?))?;
    let data = entry.variable_data.as_deref()?;
    let linear = linear(data, 0).ok()??;
    Some(Binding {
        target: Target::Field(field),
        variable: linear.reference??,
        multiplier: linear.multiplier,
    })
}

/// Whether an entry's value names a variable, so that one naming none clears its field.
fn references_variable(entry: &VariableDataMapEntry) -> bool {
    entry
        .variable_data
        .as_ref()
        .and_then(|data| data.data_type.as_ref())
        .is_some_and(|ty| matches!(name_of(ty).as_str(), "ALIAS" | "EXPRESSION"))
}

/// The variables a record binds its fields and paints to. A later entry for a field replaces an
/// earlier one, and an entry naming no variable clears it.
pub fn bindings(record: &NodeChange) -> Vec<Binding> {
    let mut bindings: Vec<Binding> = Vec::new();
    for entry in consumption_entries(record) {
        let field = entry
            .variable_field
            .as_ref()
            .and_then(|field| Field::from_kiwi(&name_of(field)));
        if let Some(binding) = entry_binding(entry) {
            bindings.retain(|known| known.target != binding.target);
            bindings.push(binding);
        } else if let Some(field) = field
            && !references_variable(entry)
        {
            bindings.retain(|known| known.target != Target::Field(field));
        }
    }
    for (list, paints) in [
        (PaintList::Fills, record.fill_paints()),
        (PaintList::Strokes, record.stroke_paints()),
    ] {
        for (index, paint) in paints.into_iter().flatten().enumerate() {
            let guid = paint
                .color_var
                .as_ref()
                .and_then(|data| data.value.as_ref())
                .and_then(|value| value.alias.as_ref())
                .and_then(|alias| alias.guid.as_ref());
            if let Some(guid) = guid {
                let target = Target::Paint { list, index };
                bindings.retain(|known| known.target != target);
                bindings.push(Binding {
                    target,
                    variable: guid_id(guid),
                    multiplier: 1.0,
                });
            }
        }
    }
    // Effects bind by their index among the effects the scene graph models; a shadow binds
    // every property, any other effect its radius (`effectBindingsFromKiwi`).
    let mut index = 0;
    for effect in record.effects().into_iter().flatten() {
        let ty = effect.r#type.as_ref().map(name_of).unwrap_or_default();
        let shadow = matches!(ty.as_str(), "DROP_SHADOW" | "INNER_SHADOW");
        let modeled = shadow
            || matches!(
                ty.as_str(),
                "LAYER_BLUR" | "BACKGROUND_BLUR" | "FOREGROUND_BLUR" | "GLASS" | "NOISE" | "GRAIN"
            );
        if !modeled {
            continue;
        }
        for property in EffectProperty::ALL {
            if !shadow && property != EffectProperty::Radius {
                continue;
            }
            let data = match property {
                EffectProperty::Color => &effect.color_var,
                EffectProperty::Radius => &effect.radius_var,
                EffectProperty::Spread => &effect.spread_var,
                EffectProperty::OffsetX => &effect.x_var,
                EffectProperty::OffsetY => &effect.y_var,
            };
            let guid = data
                .as_ref()
                .and_then(|data| data.value.as_ref())
                .and_then(|value| value.alias.as_ref())
                .and_then(|alias| alias.guid.as_ref());
            if let Some(guid) = guid {
                let target = Target::Effect { index, property };
                bindings.retain(|known| known.target != target);
                bindings.push(Binding {
                    target,
                    variable: guid_id(guid),
                    multiplier: 1.0,
                });
            }
        }
        index += 1;
    }
    bindings
}

/// The text fields a text style's record binds: those a layer's table names, and its weight,
/// which `FONT_STYLE` binds when it names a number variable (`textStyleBoundVariables`).
pub fn text_style_bindings(style: &NodeChange) -> Vec<Binding> {
    let mut found = bindings(style);
    for entry in consumption_entries(style) {
        let weight = entry
            .variable_field
            .as_ref()
            .is_some_and(|field| name_of(field) == "FONT_STYLE")
            && entry
                .variable_data
                .as_ref()
                .and_then(|data| data.resolved_data_type.as_ref())
                .is_some_and(|ty| name_of(ty) == "FLOAT");
        let variable = entry
            .variable_data
            .as_deref()
            .and_then(|data| linear(data, 0).ok().flatten())
            .and_then(|linear| linear.reference.flatten());
        if let (true, Some(variable)) = (weight, variable) {
            found.retain(|known| known.target != Target::Field(Field::FontWeight));
            found.push(Binding {
                target: Target::Field(Field::FontWeight),
                variable,
                multiplier: 1.0,
            });
        }
    }
    found.retain(|binding| {
        matches!(
            binding.target,
            Target::Field(
                Field::FontFamily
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
        let Some(field) = entry
            .variable_field
            .as_ref()
            .and_then(|field| Field::from_kiwi(&name_of(field)))
        else {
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
