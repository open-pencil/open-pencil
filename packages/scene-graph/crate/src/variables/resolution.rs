//! Resolving a variable in the modes a layer is in, following
//! `packages/scene-graph/src/variables/resolution.ts` and `value.ts`: aliases are followed into
//! their own collections' modes, composed colors and formulas computed from their operands.
//! [`Variables::resolve_strictly`] says why a variable does not resolve; the others give what the
//! canvas draws, or nothing.

use std::collections::{HashMap, HashSet};

use super::formula::{self, FormulaError, MAX_FORMULA_DEPTH};
use super::{Color, Id, Literal, Operand, Value, Variable, VariableType, Variables};

/// Why a variable does not resolve, as `VariableResolutionError`'s code says it.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum Code {
    /// It leads back to itself.
    Cycle,
    /// Its chain of variables is deeper than formulas may nest.
    Depth,
    MissingVariable,
    /// It has no value in the mode, its collection's default, or any other.
    MissingValue,
    /// Its value is not one its type gives.
    Type,
    NonFinite,
}

#[derive(Debug, Clone, PartialEq, Eq)]
pub enum Error {
    Resolution { code: Code, variable: Id },
    Formula(FormulaError),
}

impl From<FormulaError> for Error {
    fn from(error: FormulaError) -> Self {
        Self::Formula(error)
    }
}

impl core::fmt::Display for Error {
    fn fmt(&self, f: &mut core::fmt::Formatter<'_>) -> core::fmt::Result {
        match self {
            Self::Resolution { code, variable } => write!(f, "{code:?} resolving {variable}"),
            Self::Formula(error) => error.fmt(f),
        }
    }
}

impl std::error::Error for Error {}

fn failed(code: Code, variable: &str) -> Error {
    Error::Resolution {
        code,
        variable: variable.to_owned(),
    }
}

/// The mode each collection is in, for one resolution.
pub type ModeFor<'m> = &'m dyn Fn(&str) -> String;

/// Values already resolved in one mode context, shared between lookups in it.
pub type Memo = HashMap<Id, Literal>;

/// Whether a resolved value is one a variable of this type gives.
fn fits_type(value: &Literal, ty: VariableType) -> bool {
    match ty {
        VariableType::Color => matches!(value, Literal::Color(_)),
        VariableType::Easing => matches!(value, Literal::Easing(_)),
        VariableType::Boolean => matches!(value, Literal::Boolean(_)),
        VariableType::String => matches!(value, Literal::String(_)),
        VariableType::Float | VariableType::Timing => matches!(value, Literal::Number(_)),
    }
}

/// A resolved value the canvas can draw for a variable of this type, or nothing.
fn drawable(value: Option<Literal>, ty: VariableType) -> Option<Literal> {
    value.filter(|value| {
        fits_type(value, ty) && !matches!(value, Literal::Number(number) if !number.is_finite())
    })
}

/// One strict resolution: the variables being resolved, and the values finished so far.
struct Strict<'v, 'm> {
    variables: &'v Variables,
    mode_for: ModeFor<'m>,
    visiting: HashSet<Id>,
    memo: &'m mut Memo,
}

impl Strict<'_, '_> {
    /// `resolveVariableInModes`.
    fn resolve(&mut self, id: &str) -> Result<Literal, Error> {
        if let Some(cached) = self.memo.get(id) {
            return Ok(cached.clone());
        }
        if self.visiting.contains(id) {
            return Err(failed(Code::Cycle, id));
        }
        if self.visiting.len() >= MAX_FORMULA_DEPTH {
            return Err(failed(Code::Depth, id));
        }
        let variables = self.variables;
        let variable = variables
            .variable(id)
            .ok_or_else(|| failed(Code::MissingVariable, id))?;
        let mode = (self.mode_for)(&variable.collection_id);
        let value = variables
            .value_in_mode(variable, &mode)
            .ok_or_else(|| failed(Code::MissingValue, id))?;
        self.definition(variable, value)
    }

    /// One variable's definition in its mode context, its dependencies in theirs
    /// (`evaluateDefinition`).
    fn definition(&mut self, variable: &Variable, value: &Value) -> Result<Literal, Error> {
        self.visiting.insert(variable.id.clone());
        let result = self.value(value);
        self.visiting.remove(&variable.id);
        let result = result?;
        match result {
            Some(result) if fits_type(&result, variable.ty) => {
                if matches!(result, Literal::Number(number) if !number.is_finite()) {
                    return Err(failed(Code::NonFinite, &variable.id));
                }
                // Failures can depend on the current path's depth; only finished values are kept.
                self.memo.insert(variable.id.clone(), result.clone());
                Ok(result)
            }
            _ => Err(failed(Code::Type, &variable.id)),
        }
    }

    /// A value, its operands resolved in this context (`resolveVariableValue`).
    fn value(&mut self, value: &Value) -> Result<Option<Literal>, Error> {
        Ok(match value {
            Value::Unsupported { .. } => None,
            Value::Literal(literal) => Some(literal.clone()),
            Value::Alias(id) => Some(self.resolve(id)?),
            Value::Formula { ty, node } => {
                let result = formula::evaluate(node, &mut |id| self.resolve(id).map(Some), 0)?;
                if formula::value_type(&result)? != *ty {
                    return Err(FormulaError("Wrong formula result type".to_owned()).into());
                }
                Some(result)
            }
            Value::ComposeColor { color, opacity } => {
                let color = match color {
                    Operand::Value(color) => Some(Literal::Color(*color)),
                    Operand::Alias(id) => Some(self.resolve(id)?),
                };
                let opacity = match opacity {
                    Operand::Value(opacity) => Some(Literal::Number(*opacity)),
                    Operand::Alias(id) => Some(self.resolve(id)?),
                };
                match (color, opacity) {
                    (Some(Literal::Color(color)), Some(Literal::Number(opacity)))
                        if color.is_finite() && opacity.is_finite() =>
                    {
                        Some(Literal::Color(Color {
                            a: (opacity / 100.0).clamp(0.0, 1.0),
                            ..color
                        }))
                    }
                    _ => None,
                }
            }
        })
    }
}

impl Variables {
    /// What a variable resolves to with each collection in the mode `mode_for` gives, or why it
    /// does not (`resolveVariableInModes`). `memo` shares values between lookups in one mode
    /// context.
    pub fn resolve_strictly(
        &self,
        id: &str,
        mode_for: ModeFor<'_>,
        memo: &mut Memo,
    ) -> Result<Literal, Error> {
        Strict {
            variables: self,
            mode_for,
            visiting: HashSet::new(),
            memo,
        }
        .resolve(id)
    }

    /// What the canvas draws for a variable, or nothing when it does not resolve
    /// (`resolveInModes`). Literals and alias chains, which most bindings are, resolve in a loop;
    /// an expression on the way takes the strict resolver.
    pub fn resolve_in(&self, id: &str, mode_for: ModeFor<'_>, memo: &mut Memo) -> Option<Literal> {
        if let Some(cached) = memo.get(id) {
            return Some(cached.clone());
        }
        let initial = self.variable(id)?;
        let mut current = initial;
        for _ in 0..MAX_FORMULA_DEPTH {
            let value = self.value_in_mode(current, &mode_for(&current.collection_id));
            let result = match value {
                Some(Value::Alias(alias)) => {
                    current = self.variable(alias)?;
                    continue;
                }
                Some(Value::Literal(literal)) => Some(literal.clone()),
                Some(expression) => Strict {
                    variables: self,
                    mode_for,
                    visiting: HashSet::new(),
                    memo,
                }
                .definition(current, expression)
                .ok(),
                None => None,
            };
            return drawable(result, initial.ty);
        }
        None
    }

    /// The collections whose modes decide what a variable resolves to: its own, and those of
    /// the variables it names, at any depth and in any mode (`collectionsResolving`).
    pub fn collections_resolving(&self, id: &str) -> HashSet<Id> {
        let mut collections = HashSet::new();
        let mut seen: HashSet<Id> = HashSet::new();
        let mut pending = vec![id.to_owned()];
        while let Some(id) = pending.pop() {
            if !seen.insert(id.clone()) {
                continue;
            }
            let Some(variable) = self.variable(&id) else {
                continue;
            };
            collections.insert(variable.collection_id.clone());
            for (_, value) in &variable.values_by_mode {
                pending.extend(value.references());
            }
        }
        collections
    }

    /// A variable's value in `mode` for its own collection, every other collection in its default
    /// (`resolveVariable`).
    pub fn resolve(&self, id: &str, mode: Option<&str>) -> Option<Literal> {
        let own = self.variable(id)?.collection_id.as_str();
        let mode_for = |collection: &str| match mode {
            Some(mode) if collection == own => mode.to_owned(),
            _ => self.default_mode(collection).to_owned(),
        };
        self.resolve_in(id, &mode_for, &mut Memo::new())
    }
}
