//! Variable formulas, following `packages/scene-graph/src/variables/formula/`: a tree of
//! literals, references to other variables, and operations, each operator checked against the
//! operand types Figma's expression signatures list before it computes.

use serde::Serialize;

use super::text::{variable_text, variable_truthy};
use super::{AliasOf, Id, Literal};

/// How deeply a formula, or a chain of variables, may nest.
pub const MAX_FORMULA_DEPTH: usize = 64;

/// The types a formula computes with and gives; easings and timings are not among them.
#[derive(Debug, Clone, Copy, PartialEq, Eq, Hash, Serialize)]
#[serde(rename_all = "SCREAMING_SNAKE_CASE")]
pub enum FormulaType {
    Color,
    Float,
    String,
    Boolean,
}

/// The arithmetic, comparison, logic, and conversions a formula combines values with.
#[derive(Debug, Clone, Copy, PartialEq, Eq, Hash, Serialize)]
#[serde(rename_all = "camelCase")]
pub enum Operator {
    Add,
    Subtract,
    Multiply,
    Divide,
    Negate,
    Equal,
    NotEqual,
    Less,
    LessOrEqual,
    Greater,
    GreaterOrEqual,
    And,
    Or,
    Not,
    Text,
    Truthy,
    If,
}

/// One node of a formula.
#[derive(Debug, Clone, PartialEq)]
pub enum FormulaNode {
    Literal(Literal),
    Reference(Id),
    Operation {
        operator: Operator,
        operands: Vec<Self>,
    },
}

impl Serialize for FormulaNode {
    fn serialize<S: serde::Serializer>(&self, serializer: S) -> Result<S::Ok, S::Error> {
        #[derive(Serialize)]
        struct Operation<'a> {
            operator: Operator,
            operands: &'a [FormulaNode],
        }
        match self {
            Self::Literal(literal) => literal.serialize(serializer),
            Self::Reference(id) => AliasOf(id).serialize(serializer),
            Self::Operation { operator, operands } => Operation {
                operator: *operator,
                operands,
            }
            .serialize(serializer),
        }
    }
}

impl FormulaNode {
    /// The variables the formula names, in the order it names them.
    pub fn references(&self, found: &mut Vec<Id>) {
        match self {
            Self::Literal(_) => {}
            Self::Reference(id) => found.push(id.clone()),
            Self::Operation { operands, .. } => {
                for operand in operands {
                    operand.references(found);
                }
            }
        }
    }
}

/// Why a formula does not compute, as the scene graph's `VariableFormulaError` says it.
#[derive(Debug, Clone, PartialEq, Eq)]
pub struct FormulaError(pub String);

impl core::fmt::Display for FormulaError {
    fn fmt(&self, f: &mut core::fmt::Formatter<'_>) -> core::fmt::Result {
        f.write_str(&self.0)
    }
}

impl std::error::Error for FormulaError {}

fn error<T>(message: impl Into<String>) -> Result<T, FormulaError> {
    Err(FormulaError(message.into()))
}

use FormulaType::{Boolean as B, Color as C, Float as F, String as S};

/// One set of operand types an operator takes, and the type it then gives.
type Overload = (&'static [FormulaType], FormulaType);

/// The types `text()`, `truthy()`, and the equalities take.
const TEXT_TYPES: [FormulaType; 3] = [F, B, S];

impl Operator {
    /// How the operator is written: its symbol, or a call's name with `()`.
    fn name(self) -> &'static str {
        match self {
            Self::Add => "+",
            Self::Subtract | Self::Negate => "-",
            Self::Multiply => "*",
            Self::Divide => "/",
            Self::Equal => "==",
            Self::NotEqual => "!=",
            Self::Less => "<",
            Self::LessOrEqual => "<=",
            Self::Greater => ">",
            Self::GreaterOrEqual => ">=",
            Self::And => "and",
            Self::Or => "or",
            Self::Not => "not",
            Self::Text => "text()",
            Self::Truthy => "truthy()",
            Self::If => "if()",
        }
    }

    pub fn arity(self) -> usize {
        match self {
            Self::Negate | Self::Not | Self::Text | Self::Truthy => 1,
            Self::If => 3,
            _ => 2,
        }
    }

    fn is_call(self) -> bool {
        matches!(self, Self::Text | Self::Truthy | Self::If)
    }

    /// The operand types the operator takes, as Figma's expression signatures list them.
    fn overloads(self) -> Vec<Overload> {
        match self {
            Self::Add => vec![
                (&[F, F], F),
                (&[S, S], S),
                (&[S, F], S),
                (&[F, S], S),
                (&[S, B], S),
                (&[B, S], S),
            ],
            Self::Subtract | Self::Multiply | Self::Divide => vec![(&[F, F], F)],
            Self::Negate => vec![(&[F], F)],
            Self::Equal | Self::NotEqual => vec![(&[F, F], B), (&[B, B], B), (&[S, S], B)],
            Self::Less | Self::LessOrEqual | Self::Greater | Self::GreaterOrEqual => {
                vec![(&[F, F], B)]
            }
            Self::And | Self::Or => vec![(&[B, B], B)],
            Self::Not => vec![(&[B], B)],
            Self::Text => TEXT_TYPES.iter().map(|ty| (one(*ty), S)).collect(),
            Self::Truthy => TEXT_TYPES.iter().map(|ty| (one(*ty), B)).collect(),
            Self::If => vec![
                (&[B, F, F], F),
                (&[B, B, B], B),
                (&[B, S, S], S),
                (&[B, C, C], C),
            ],
        }
    }

    /// What the error says when no overload takes the operands.
    fn needs(self) -> &'static str {
        match self {
            Self::Add => "adds numbers or joins text",
            Self::Equal | Self::NotEqual => {
                "compares two numbers, two texts, or two true or false values"
            }
            Self::And | Self::Or | Self::Not => "needs true or false",
            Self::Text | Self::Truthy => "needs a number, text, or true or false",
            Self::If => "needs true or false, then two values of the same type",
            _ => "needs numbers",
        }
    }

    /// Computes an operation whose operands were checked against its overloads.
    fn apply(self, operands: Vec<Literal>) -> Result<Literal, FormulaError> {
        use Literal::{Boolean, Number};
        let number = |at: usize| match operands.get(at) {
            Some(Number(value)) => *value,
            _ => f64::NAN,
        };
        let truth = |at: usize| matches!(operands.get(at), Some(Boolean(true)));
        let arithmetic = |apply: fn(f64, f64) -> f64| Number(apply(number(0), number(1)));
        let compare = |apply: fn(f64, f64) -> bool| Boolean(apply(number(0), number(1)));
        Ok(match self {
            Self::Add => match (operands.first(), operands.get(1)) {
                (Some(Number(a)), Some(Number(b))) => Number(a + b),
                (Some(a), Some(b)) => Literal::String(
                    variable_text(a).unwrap_or_default() + &variable_text(b).unwrap_or_default(),
                ),
                _ => return error("Wrong number of operands for +"),
            },
            Self::Subtract => arithmetic(|a, b| a - b),
            Self::Multiply => arithmetic(|a, b| a * b),
            Self::Divide => {
                if number(1) == 0.0 {
                    return error("Cannot divide by zero");
                }
                arithmetic(|a, b| a / b)
            }
            Self::Negate => Number(-number(0)),
            Self::Equal => Boolean(operands.first() == operands.get(1)),
            Self::NotEqual => Boolean(operands.first() != operands.get(1)),
            Self::Less => compare(|a, b| a < b),
            Self::LessOrEqual => compare(|a, b| a <= b),
            Self::Greater => compare(|a, b| a > b),
            Self::GreaterOrEqual => compare(|a, b| a >= b),
            Self::And => Boolean(truth(0) && truth(1)),
            Self::Or => Boolean(truth(0) || truth(1)),
            Self::Not => Boolean(!truth(0)),
            Self::Text => {
                Literal::String(operands.first().and_then(variable_text).unwrap_or_default())
            }
            Self::Truthy => Boolean(
                operands
                    .first()
                    .and_then(variable_truthy)
                    .unwrap_or_default(),
            ),
            Self::If => {
                let mut operands = operands.into_iter();
                let condition = operands.next();
                let (then, otherwise) = (operands.next(), operands.next());
                match (condition, then, otherwise) {
                    (Some(Boolean(true)), Some(then), _) => then,
                    (Some(_), _, Some(otherwise)) => otherwise,
                    _ => return error("if() takes 3 values"),
                }
            }
        })
    }
}

/// One operand type as a slice, for the overloads of the one-operand calls.
fn one(ty: FormulaType) -> &'static [FormulaType] {
    match ty {
        F => &[F],
        B => &[B],
        S => &[S],
        C => &[C],
    }
}

/// The type of a value a formula holds or a variable gives.
pub fn value_type(value: &Literal) -> Result<FormulaType, FormulaError> {
    match value {
        Literal::Number(_) => Ok(F),
        Literal::Boolean(_) => Ok(B),
        Literal::String(_) => Ok(S),
        Literal::Color(color) if color.is_finite() => Ok(C),
        _ => error("Formulas use numbers, text, true or false, and colors"),
    }
}

/// Checks operand types against an operator's signatures; the error says what it needs.
pub fn check_operands(
    operator: Operator,
    types: &[FormulaType],
) -> Result<FormulaType, FormulaError> {
    if let Some((_, result)) = operator
        .overloads()
        .into_iter()
        .find(|(operands, _)| *operands == types)
    {
        return Ok(result);
    }
    let arity = operator.arity();
    if types.len() != arity {
        if !operator.is_call() {
            return error(format!("Wrong number of operands for {}", operator.name()));
        }
        let values = if arity == 1 { "value" } else { "values" };
        return error(format!("{} takes {arity} {values}", operator.name()));
    }
    error(format!("{} {}", operator.name(), operator.needs()))
}

/// The types an operator can give when some operand types are unknown, written as `None`.
fn result_types(operator: Operator, types: &[Option<FormulaType>]) -> Vec<FormulaType> {
    let mut results = Vec::new();
    if types.len() != operator.arity() {
        return results;
    }
    for (operands, result) in operator.overloads() {
        let fits = operands
            .iter()
            .zip(types)
            .all(|(operand, ty)| ty.is_none_or(|ty| ty == *operand));
        if fits && !results.contains(&result) {
            results.push(result);
        }
    }
    results
}

/// The type a formula gives, checking each operator's operands on the way. `reference` gives a
/// variable's type, or none where it is not known, which any operand type then fits; the result
/// is none when it depends on such a reference.
pub fn infer_type(
    node: &FormulaNode,
    reference: &dyn Fn(&str) -> Option<FormulaType>,
    depth: usize,
) -> Result<Option<FormulaType>, FormulaError> {
    if depth > MAX_FORMULA_DEPTH {
        return error("Formula is too deeply nested");
    }
    match node {
        FormulaNode::Literal(literal) => value_type(literal).map(Some),
        FormulaNode::Reference(id) => Ok(reference(id)),
        FormulaNode::Operation { operator, operands } => {
            let types = operands
                .iter()
                .map(|operand| infer_type(operand, reference, depth + 1))
                .collect::<Result<Vec<_>, _>>()?;
            if let Some(known) = types.iter().copied().collect::<Option<Vec<_>>>() {
                return check_operands(*operator, &known).map(Some);
            }
            let results = result_types(*operator, &types);
            if results.is_empty() {
                let assumed: Vec<FormulaType> = types.iter().map(|ty| ty.unwrap_or(F)).collect();
                check_operands(*operator, &assumed)?;
            }
            Ok(if let [only] = results.as_slice() {
                Some(*only)
            } else {
                None
            })
        }
    }
}

/// A finite number, or any other value a formula holds; anything else is refused.
fn checked(value: Literal) -> Result<Literal, FormulaError> {
    match value {
        Literal::Number(number) if !number.is_finite() => error("Formula result must be finite"),
        Literal::Number(_) => Ok(value),
        _ => value_type(&value).map(|_| value),
    }
}

/// Evaluates a formula. Every operand is evaluated, so `false and` or `if()` with an invalid
/// operand still fails. `resolve` gives a referenced variable's value, or none.
pub fn evaluate(
    node: &FormulaNode,
    resolve: &mut dyn FnMut(&str) -> Result<Option<Literal>, super::Error>,
    depth: usize,
) -> Result<Literal, super::Error> {
    if depth > MAX_FORMULA_DEPTH {
        return Ok(error("Formula is too deeply nested")?);
    }
    match node {
        FormulaNode::Literal(literal) => Ok(checked(literal.clone())?),
        FormulaNode::Reference(id) => match resolve(id)? {
            Some(value) => Ok(checked(value)?),
            None => Ok(error(format!("Cannot resolve variable {id}"))?),
        },
        FormulaNode::Operation { operator, operands } => {
            let values = operands
                .iter()
                .map(|operand| evaluate(operand, resolve, depth + 1))
                .collect::<Result<Vec<_>, _>>()?;
            let types = values
                .iter()
                .map(value_type)
                .collect::<Result<Vec<_>, _>>()?;
            check_operands(*operator, &types)?;
            Ok(checked(operator.apply(values)?)?)
        }
    }
}
