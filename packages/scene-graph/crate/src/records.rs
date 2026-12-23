//! What the scene graph reads the same way from the fig crate's Kiwi records wherever it reads
//! them: ids, finite numbers, styles by id, a variable value's data type, the effects the scene graph models, and the modes a
//! record sets.

use std::collections::HashMap;

use indexmap::IndexMap;
use open_pencil_fig::index::{NO_GUID, guid_string};
use open_pencil_fig::model::{
    EffectType, GUID, NodeChange, StyleId, VariableData, VariableDataType, VariableResolvedDataType,
};
use serde::Serialize;

use crate::variables::Id;

/// Text by key, in the order the keys were first set.
pub type Entries = IndexMap<String, String>;

/// The side of a layer whose record has no size.
pub const UNSIZED_LAYER_SIDE: f64 = 100.0;

/// The scene graph's id for a record's GUID, `session:local`.
pub fn id_of(guid: &GUID) -> Id {
    guid_string(guid.packed())
}

/// An id, or `None` for the unset GUID, which many layers share and names none.
pub fn set_id(guid: Option<&GUID>) -> Option<Id> {
    guid.filter(|guid| guid.packed() != NO_GUID).map(id_of)
}

/// A style reference's id, or `None` for the unset GUID, which clears one.
pub fn style_id(style: Option<&StyleId>) -> Option<Id> {
    set_id(style?.guid.as_ref())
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

/// An effect type the scene graph models.
#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize)]
#[serde(rename_all = "SCREAMING_SNAKE_CASE")]
pub enum EffectKind {
    DropShadow,
    InnerShadow,
    BackgroundBlur,
    ForegroundBlur,
    Glass,
    Noise,
    Texture,
    Shader,
}

/// The scene graph's type for a record's effect, or `None` for one it does not model
/// (`modeledEffectType`).
pub fn effect_kind(ty: Option<&EffectType>) -> Option<EffectKind> {
    Some(match ty? {
        EffectType::DropShadow => EffectKind::DropShadow,
        EffectType::InnerShadow => EffectKind::InnerShadow,
        EffectType::BackgroundBlur => EffectKind::BackgroundBlur,
        EffectType::ForegroundBlur => EffectKind::ForegroundBlur,
        EffectType::Glass => EffectKind::Glass,
        EffectType::Noise => EffectKind::Noise,
        EffectType::Grain => EffectKind::Texture,
        // A Figma shader effect, kept for Figma; OpenPencil draws the layer as it is.
        EffectType::Custom => EffectKind::Shader,
        _ => return None,
    })
}

/// Whether the scene graph models an effect of this type. Bindings name an effect by its index
/// among these, so every reader of a record's effects counts the same way
/// (`modeledEffectIndexes`).
pub fn is_modeled_effect(ty: Option<&EffectType>) -> bool {
    effect_kind(ty).is_some()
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

/// A number the scene graph keeps: a saved NaN or infinity reads as a field left out, since one
/// would hide a whole page from the renderer's spatial index (`withFiniteNumbers`).
pub fn finite(value: Option<f64>) -> Option<f64> {
    value.filter(|value| value.is_finite())
}

/// A finite number, or 0 for any other and for a field left out.
pub fn finite_or_zero(value: Option<f64>) -> f64 {
    finite(value).unwrap_or(0.0)
}

/// The styles of an override table by id: of entries sharing one, the last.
pub fn styles_by_id(table: Option<&Vec<NodeChange>>) -> HashMap<u32, &NodeChange> {
    table
        .into_iter()
        .flatten()
        .filter_map(|style| Some((style.style_id()?, style)))
        .collect()
}
