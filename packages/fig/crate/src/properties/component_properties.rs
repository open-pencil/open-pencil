//! Component property records as the reader prepares them before layering
//! (`packages/fig/src/document/property-records.ts` and `document/property-inheritance.ts`).

use std::rc::Rc;
use std::sync::Arc;

use crate::model::{
    ComponentPropDef, ComponentPropNodeField, ComponentPropRef, NodeChange, NodeValue,
    VariableDataType, VariableField,
};

/// The layer field a component property binds through a parameter map entry for `field`.
fn bound_field(field: &VariableField) -> Option<ComponentPropNodeField> {
    Some(match field {
        VariableField::Visible => ComponentPropNodeField::Visible,
        VariableField::TextData => ComponentPropNodeField::TextData,
        VariableField::OverriddenSymbolId => ComponentPropNodeField::OverriddenSymbolId,
        VariableField::SlotContentId => ComponentPropNodeField::SlotContentId,
        _ => return None,
    })
}

/// Gives a record, and the records inside it, its property references from its parameter map
/// alone: Figma draws nothing from a legacy `componentPropRefs` entry, so they are the map's
/// (`normalizeComponentPropertyRecords`).
pub fn normalize(node: &mut NodeChange) {
    let references: Vec<ComponentPropRef> = node
        .parameter_consumption_map()
        .and_then(|map| map.entries.as_deref())
        .unwrap_or_default()
        .iter()
        .filter_map(|entry| {
            let data = entry.variable_data.as_deref()?;
            if data.data_type != Some(VariableDataType::PropRef) {
                return None;
            }
            let definition = data
                .value
                .as_deref()?
                .prop_ref_value
                .as_deref()?
                .def_id
                .clone()?;
            Some(ComponentPropRef {
                def_id: Some(definition),
                component_prop_node_field: Some(bound_field(entry.variable_field.as_ref()?)?),
                ..ComponentPropRef::default()
            })
        })
        .collect();
    node.set_component_prop_refs((!references.is_empty()).then_some(references));
    for entry in nested(node) {
        normalize(entry);
    }
}

/// A text's ranges, a vector's regions, and an instance's overrides and derived entries: records
/// of their own inside a record. A record read fresh holds its values alone, so none is copied.
pub fn nested(node: &mut NodeChange) -> impl Iterator<Item = &mut NodeChange> {
    node.values_mut()
        .filter_map(|value| match value {
            NodeValue::TextData(text) => Arc::make_mut(text).style_override_table.as_mut(),
            NodeValue::VectorData(vector) => Arc::make_mut(vector).style_override_table.as_mut(),
            NodeValue::SymbolData(data) => Arc::make_mut(data).symbol_overrides.as_mut(),
            NodeValue::DerivedSymbolData(derived) => Some(Arc::make_mut(derived)),
            _ => None,
        })
        .flatten()
}

/// Whether a definition holds its default as variable data, which Figma writes beside or instead
/// of `initialValue`.
fn has_typed_default(definition: &ComponentPropDef) -> bool {
    let data = definition.var_value.as_deref();
    data.is_some_and(|data| data.value.is_some())
}

/// Completes a record's definitions that name a parent definition with the fields of the one
/// they copy, taken from the nearest of `ancestors`' definitions (`inheritFromAncestors`).
/// `ancestors` run inward, each already completed.
pub fn inherit(definitions: &mut [ComponentPropDef], ancestors: &[Rc<[ComponentPropDef]>]) {
    for definition in definitions {
        let Some(parent) = definition.parent_prop_def_id.clone() else {
            continue;
        };
        for candidates in ancestors.iter().rev() {
            let mut matches = candidates
                .iter()
                .filter(|candidate| candidate.id.as_ref() == Some(&parent));
            let found = match (matches.next(), matches.next()) {
                (None, _) => continue,
                (Some(found), None) => found,
                // An ambiguous parent names no definition; the reader refuses the file.
                (Some(_), Some(_)) => break,
            };
            let mut completed = found.clone();
            // Its own default, in either field, stands over the one it copies.
            if definition.initial_value.is_none() && has_typed_default(definition) {
                completed.initial_value = None;
            }
            completed.overlay(core::mem::take(definition));
            *definition = completed;
            break;
        }
    }
}
