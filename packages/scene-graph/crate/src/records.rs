//! What the scene graph reads the same way from the fig crate's Kiwi records wherever it reads
//! them: ids, a variable value's data type, the effects the scene graph models, and the modes a
//! record sets.

use open_pencil_fig::index::guid_string;
use open_pencil_fig::model::{
    EffectType, GUID, NodeChange, VariableData, VariableDataType, VariableResolvedDataType,
};
use serde::Serialize;

use crate::variables::Id;

/// The scene graph's id for a record's GUID, `session:local`.
pub fn id_of(guid: &GUID) -> Id {
    guid_string(guid.packed())
}

/// The name a schema gives an enum member, as the file writes it, for a value kept or reported
/// as the file wrote it.
pub fn kiwi_name(value: &impl Serialize) -> String {
    match serde_json::to_value(value) {
        Ok(serde_json::Value::String(name)) => name,
        _ => String::new(),
    }
}

/// What a variable value holds, as the reader tells it: by the data type it names, or by its
/// resolved type where it names none.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum DataType {
    Alias,
    Expression,
    Color,
    Boolean,
    String,
    Float,
    Easing,
    Other,
}

pub fn data_type(data: &VariableData) -> DataType {
    match (&data.data_type, &data.resolved_data_type) {
        (Some(ty), _) => match ty {
            VariableDataType::Alias => DataType::Alias,
            VariableDataType::Expression => DataType::Expression,
            VariableDataType::Color => DataType::Color,
            VariableDataType::Boolean => DataType::Boolean,
            VariableDataType::String => DataType::String,
            VariableDataType::Float => DataType::Float,
            VariableDataType::Easing => DataType::Easing,
            _ => DataType::Other,
        },
        (None, Some(ty)) => match ty {
            VariableResolvedDataType::Color => DataType::Color,
            VariableResolvedDataType::Boolean => DataType::Boolean,
            VariableResolvedDataType::String => DataType::String,
            VariableResolvedDataType::Float => DataType::Float,
            VariableResolvedDataType::Easing => DataType::Easing,
            _ => DataType::Other,
        },
        (None, None) => DataType::Other,
    }
}

/// Whether the scene graph models an effect of this type. Bindings name an effect by its index
/// among these, so every reader of a record's effects counts the same way
/// (`modeledEffectIndexes`).
pub fn is_modeled_effect(ty: Option<&EffectType>) -> bool {
    matches!(
        ty,
        Some(
            EffectType::DropShadow
                | EffectType::InnerShadow
                | EffectType::ForegroundBlur
                | EffectType::BackgroundBlur
                | EffectType::Glass
                | EffectType::Noise
                | EffectType::Grain
        )
    )
}

/// Whether an effect is a shadow, which binds every property; any other binds its radius.
pub fn is_shadow(ty: Option<&EffectType>) -> bool {
    matches!(ty, Some(EffectType::DropShadow | EffectType::InnerShadow))
}

/// The modes a record sets, each a collection and the mode it is in; none for a record without
/// a mode map, and an entry without a mode, which takes the mode from above, left out.
pub fn modes_set(record: &NodeChange) -> Option<Vec<(Id, Id)>> {
    let entries = record.variable_mode_by_set_map()?.entries.as_ref()?;
    Some(
        entries
            .iter()
            .filter_map(|entry| {
                let set = entry.variable_set_id.as_ref()?.guid.as_ref()?;
                Some((id_of(set), id_of(entry.variable_mode_id.as_ref()?)))
            })
            .collect(),
    )
}
