//! A document's variables, following `packages/scene-graph/src/variables/` and the types in
//! `packages/scene-graph/src/types.ts`. A collection has modes, the first its default; a variable
//! has one value per mode: a literal, an alias of another variable, a color composed from a color
//! and an opacity, a formula, or an expression OpenPencil cannot evaluate, kept as unsupported.

pub mod formula;
mod import;
mod resolution;
#[cfg(test)]
mod tests;
pub mod text;

use std::collections::HashMap;

use serde::ser::SerializeMap;
use serde::{Serialize, Serializer};

pub use formula::{FormulaError, FormulaNode, FormulaType, Operator};
pub(crate) use import::easing_curve;
pub use import::{Diagnostic, ReadError};
pub use resolution::{Code, Error, Memo, ModeFor};

/// The id of a variable, collection, or mode, as the scene graph writes it (`session:local`).
pub type Id = String;

/// What a variable holds. A `Timing` holds a duration in seconds, an `Easing` an [`Easing`].
#[derive(Debug, Clone, Copy, PartialEq, Eq, Hash, Serialize)]
#[serde(rename_all = "SCREAMING_SNAKE_CASE")]
pub enum VariableType {
    Color,
    Float,
    String,
    Boolean,
    Easing,
    Timing,
}

/// A color with its channels between 0 and 1.
#[derive(Debug, Clone, Copy, PartialEq, Serialize)]
pub struct Color {
    pub r: f64,
    pub g: f64,
    pub b: f64,
    pub a: f64,
}

impl Color {
    fn is_finite(&self) -> bool {
        [self.r, self.g, self.b, self.a]
            .iter()
            .all(|channel| channel.is_finite())
    }
}

/// The curves and springs an easing can be, by the names `.fig` files give them.
#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize)]
#[serde(rename_all = "SCREAMING_SNAKE_CASE")]
pub enum EasingCurve {
    InCubic,
    OutCubic,
    InoutCubic,
    Linear,
    InBackCubic,
    OutBackCubic,
    InoutBackCubic,
    CustomCubic,
    Spring,
    GentleSpring,
    CustomSpring,
    SpringPresetOne,
    SpringPresetTwo,
    SpringPresetThree,
    Hold,
    EaseIn,
}

/// A CSS `cubic-bezier()`: the two control points between (0, 0) and (1, 1).
#[derive(Debug, Clone, Copy, PartialEq, Serialize)]
pub struct CubicBezier {
    pub x1: f64,
    pub y1: f64,
    pub x2: f64,
    pub y2: f64,
}

/// How a spring is edited: by its bounce, or by its three numbers.
#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize)]
#[serde(rename_all = "SCREAMING_SNAKE_CASE")]
pub enum SpringKind {
    Normalized,
    Physical,
}

/// The platform whose meaning a physical spring's numbers have.
#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize)]
#[serde(rename_all = "SCREAMING_SNAKE_CASE")]
pub enum SpringPlatform {
    IosWeb,
    Android,
}

/// A spring as its physics.
#[derive(Debug, Clone, Copy, PartialEq, Serialize)]
pub struct Spring {
    pub stiffness: f64,
    pub damping: f64,
    pub mass: f64,
    #[serde(rename = "type", skip_serializing_if = "Option::is_none")]
    pub kind: Option<SpringKind>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub platform: Option<SpringPlatform>,
}

/// An EASING variable's value: a curve or spring, and the numbers it holds as a file saves them.
#[derive(Debug, Clone, Copy, PartialEq, Serialize)]
pub struct Easing {
    pub easing: EasingCurve,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub bezier: Option<CubicBezier>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub spring: Option<Spring>,
}

/// A value a variable resolves to.
#[derive(Debug, Clone, PartialEq, Serialize)]
#[serde(untagged)]
pub enum Literal {
    Boolean(bool),
    Number(f64),
    String(String),
    Color(Color),
    Easing(Easing),
}

/// An operand of a composed color: a value, or a variable that gives it.
#[derive(Debug, Clone, PartialEq)]
pub enum Operand<T> {
    Value(T),
    Alias(Id),
}

/// A variable's value in one mode, as a document defines it.
#[derive(Debug, Clone, PartialEq)]
pub enum Value {
    Literal(Literal),
    /// The value of another variable.
    Alias(Id),
    /// Figma's two-argument color expression; the opacity is a percentage.
    ComposeColor {
        color: Operand<Color>,
        opacity: Operand<f64>,
    },
    Formula {
        ty: FormulaType,
        node: FormulaNode,
    },
    /// An expression OpenPencil cannot evaluate, which resolves to nothing. `references` holds
    /// the variable each alias in it names, in the order the format walks them, or `None` where
    /// the document lacks it; `modes` the mode of each mode key, in the same order.
    Unsupported {
        function: String,
        references: Vec<Option<Id>>,
        modes: Vec<Id>,
    },
}

impl Value {
    /// The variables a value names, its color's and opacity's and a formula's included
    /// (`variableValueReferences`).
    pub fn references(&self) -> Vec<Id> {
        match self {
            Self::Literal(_) => Vec::new(),
            Self::Alias(id) => vec![id.clone()],
            Self::ComposeColor { color, opacity } => {
                let mut references = Vec::new();
                if let Operand::Alias(id) = color {
                    references.push(id.clone());
                }
                if let Operand::Alias(id) = opacity {
                    references.push(id.clone());
                }
                references
            }
            Self::Formula { node, .. } => {
                let mut references = Vec::new();
                node.references(&mut references);
                references
            }
            Self::Unsupported { references, .. } => references.iter().flatten().cloned().collect(),
        }
    }
}

/// `{"aliasId": id}`, as the scene graph writes an alias.
struct AliasOf<'a>(&'a str);

impl Serialize for AliasOf<'_> {
    fn serialize<S: Serializer>(&self, serializer: S) -> Result<S::Ok, S::Error> {
        let mut map = serializer.serialize_map(Some(1))?;
        map.serialize_entry("aliasId", self.0)?;
        map.end()
    }
}

impl<T: Serialize> Serialize for Operand<T> {
    fn serialize<S: Serializer>(&self, serializer: S) -> Result<S::Ok, S::Error> {
        match self {
            Self::Value(value) => value.serialize(serializer),
            Self::Alias(id) => AliasOf(id).serialize(serializer),
        }
    }
}

/// The scene graph's `VariableValue` shapes, so a value compares with the TypeScript reader's.
impl Serialize for Value {
    fn serialize<S: Serializer>(&self, serializer: S) -> Result<S::Ok, S::Error> {
        match self {
            Self::Literal(literal) => literal.serialize(serializer),
            Self::Alias(id) => AliasOf(id).serialize(serializer),
            Self::ComposeColor { color, opacity } => {
                let mut map = serializer.serialize_map(Some(3))?;
                map.serialize_entry("expression", "COMPOSE_COLOR")?;
                map.serialize_entry("color", color)?;
                map.serialize_entry("opacity", opacity)?;
                map.end()
            }
            Self::Formula { ty, node } => {
                let mut map = serializer.serialize_map(Some(3))?;
                map.serialize_entry("expression", "FORMULA")?;
                map.serialize_entry("type", ty)?;
                map.serialize_entry("value", node)?;
                map.end()
            }
            Self::Unsupported {
                function,
                references,
                modes,
            } => {
                let mut map = serializer.serialize_map(Some(4))?;
                map.serialize_entry("expression", "UNSUPPORTED")?;
                map.serialize_entry("function", function)?;
                map.serialize_entry("references", references)?;
                map.serialize_entry("modes", modes)?;
                map.end()
            }
        }
    }
}

/// One mode of a collection.
#[derive(Debug, Clone, PartialEq, Serialize)]
pub struct Mode {
    #[serde(rename = "modeId")]
    pub id: Id,
    pub name: String,
}

/// A collection of variables and the modes they take values in.
#[derive(Debug, Clone, PartialEq, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct Collection {
    pub id: Id,
    pub name: String,
    /// The default mode comes first, as in Figma.
    pub modes: Vec<Mode>,
    pub default_mode_id: Id,
    /// Deleted as Figma deletes a collection: layers bound to its variables still resolve them.
    #[serde(skip_serializing_if = "std::ops::Not::not")]
    pub deleted: bool,
}

/// A variable and its value in each mode of its collection.
#[derive(Debug, Clone, PartialEq, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct Variable {
    pub id: Id,
    pub name: String,
    #[serde(rename = "type")]
    pub ty: VariableType,
    pub collection_id: Id,
    /// Values by mode id, in the order the document gives them.
    #[serde(serialize_with = "values_by_mode")]
    pub values_by_mode: Vec<(Id, Value)>,
    /// Deleted as Figma deletes a variable: layers bound to it still resolve it.
    #[serde(skip_serializing_if = "std::ops::Not::not")]
    pub deleted: bool,
}

fn values_by_mode<S: Serializer>(values: &[(Id, Value)], serializer: S) -> Result<S::Ok, S::Error> {
    let mut map = serializer.serialize_map(Some(values.len()))?;
    for (mode, value) in values {
        map.serialize_entry(mode, value)?;
    }
    map.end()
}

/// A document's collections and variables, by id.
#[derive(Debug, Clone, Default)]
pub struct Variables {
    collections: HashMap<Id, Collection>,
    variables: HashMap<Id, Variable>,
    /// The resources a document publishes under library keys, which references from other
    /// files name them by.
    library: import::Library,
}

impl Variables {
    pub fn new(
        collections: impl IntoIterator<Item = Collection>,
        variables: impl IntoIterator<Item = Variable>,
    ) -> Self {
        Self {
            collections: collections
                .into_iter()
                .map(|collection| (collection.id.clone(), collection))
                .collect(),
            variables: variables
                .into_iter()
                .map(|variable| (variable.id.clone(), variable))
                .collect(),
            library: import::Library::default(),
        }
    }

    pub fn collection(&self, id: &str) -> Option<&Collection> {
        self.collections.get(id)
    }

    pub fn variable(&self, id: &str) -> Option<&Variable> {
        self.variables.get(id)
    }

    pub fn collections(&self) -> impl Iterator<Item = &Collection> {
        self.collections.values()
    }

    pub fn variables(&self) -> impl Iterator<Item = &Variable> {
        self.variables.values()
    }

    /// Whether a mode set for a collection still picks one of its modes
    /// (`collectionHoldsMode`): a layer keeps a mode its collection removed and resolves as if
    /// none were set, and a collection the document lacks keeps every mode.
    pub fn holds_mode(&self, collection: &str, mode: &str) -> bool {
        self.collections.get(collection).is_none_or(|collection| {
            collection
                .modes
                .iter()
                .any(|candidate| candidate.id == mode)
        })
    }

    /// A collection's default mode, or none for a collection the document lacks.
    pub fn default_mode(&self, collection: &str) -> &str {
        self.collections
            .get(collection)
            .map_or("", |collection| collection.default_mode_id.as_str())
    }

    /// A variable's value in a mode: that mode's, else its collection's default mode's, else its
    /// first (`variableValueInMode`).
    pub fn value_in_mode<'v>(&self, variable: &'v Variable, mode: &str) -> Option<&'v Value> {
        let find = |wanted: &str| {
            variable
                .values_by_mode
                .iter()
                .find(|(id, _)| id == wanted)
                .map(|(_, value)| value)
        };
        find(mode)
            .or_else(|| find(self.default_mode(&variable.collection_id)))
            .or_else(|| variable.values_by_mode.first().map(|(_, value)| value))
    }
}
