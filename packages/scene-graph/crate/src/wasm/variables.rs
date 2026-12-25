//! A document's variables, each resolved in every mode of its collection.

use std::collections::BTreeMap;
use std::error::Error;

use open_pencil_fig::Document;
use serde::Serialize;

use crate::variables::{
    self, Code, Collection, Diagnostic, Id, Literal, Memo, Mode, Variable, Variables,
};

#[derive(Serialize)]
pub(super) struct Read {
    collections: Vec<Collection>,
    variables: Vec<Variable>,
    diagnostics: Vec<Diagnostic>,
    /// By variable, then by mode.
    resolved: BTreeMap<Id, BTreeMap<Id, Resolved>>,
}

/// A variable in one mode of its collection, other collections in their defaults.
#[derive(Serialize)]
struct Resolved {
    /// As `resolveVariableInModes` gives it.
    strict: Strict,
    /// As `resolveVariable` gives it.
    drawn: Option<Literal>,
}

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
enum Strict {
    Value(Literal),
    Error(&'static str),
}

/// The scene graph's name for why a variable does not resolve: `VariableResolutionError`'s code,
/// or `formula` for a formula that does not compute.
fn code(error: &variables::Error) -> &'static str {
    match error {
        variables::Error::Resolution { code, .. } => match code {
            Code::Cycle => "cycle",
            Code::Depth => "depth",
            Code::MissingVariable => "missing-variable",
            Code::MissingValue => "missing-value",
            Code::Type => "type",
            Code::NonFinite => "non-finite",
        },
        variables::Error::Formula(_) => "formula",
    }
}

fn resolved(variables: &Variables, variable: &Variable, mode: &Mode) -> Resolved {
    let mode_for = |collection: &str| {
        if collection == variable.collection_id {
            mode.id.clone()
        } else {
            variables.default_mode(collection).to_owned()
        }
    };
    let strict = variables.resolve_strictly(&variable.id, &mode_for, &mut Memo::new());
    Resolved {
        strict: strict.map_or_else(|error| Strict::Error(code(&error)), Strict::Value),
        drawn: variables.resolve(&variable.id, Some(&mode.id)),
    }
}

pub(super) fn read(document: &Document) -> Result<Read, Box<dyn Error>> {
    let (variables, diagnostics) = Variables::read(document)?;
    let in_modes = |variable: &Variable| {
        let collection = variables.collection(&variable.collection_id)?;
        let modes = collection.modes.iter();
        let modes = modes.map(|mode| (mode.id.clone(), resolved(&variables, variable, mode)));
        Some((variable.id.clone(), modes.collect()))
    };
    Ok(Read {
        collections: variables.collections().cloned().collect(),
        variables: variables.variables().cloned().collect(),
        diagnostics,
        resolved: variables.variables().filter_map(in_modes).collect(),
    })
}
