//! A `.fig` document's variables, read from its `VARIABLE_SET` and `VARIABLE` records as
//! `packages/fig/src/document/variables.ts` reads them, with what it cannot read reported, as an
//! editor load reports it, rather than refused.

use std::collections::HashMap;

use open_pencil_fig::Document;
use open_pencil_fig::model::{
    self, EasingData, EasingType, ExpressionFunction, NodeChange, SpringType, VariableData,
    VariableDataType, VariableResolvedDataType,
};

use serde::Serialize;

use crate::records::{DataType, data_type, id_of, kiwi_name};

use super::formula::{self, FormulaNode, FormulaType, MAX_FORMULA_DEPTH, Operator};
use super::{
    Collection, Color, CubicBezier, Easing, EasingCurve, Id, Literal, Mode, Operand, Spring,
    SpringKind, SpringPlatform, Value, Variable, VariableType, Variables,
};

/// What the reader leaves out of a document's variables, or reads only in part.
#[derive(Debug, Clone, PartialEq, Eq, Serialize)]
#[serde(tag = "kind", rename_all = "camelCase")]
pub enum Diagnostic {
    /// A collection or variable the reader cannot read, such as one whose collection is missing.
    Unsupported { record: Id, reason: String },
    /// A variable of a type OpenPencil does not model, such as PAINT.
    UnsupportedType { record: Id },
    /// A value whose expression OpenPencil cannot evaluate, kept as [`Value::Unsupported`].
    UnsupportedExpression {
        record: Id,
        mode: Id,
        reason: String,
    },
}

/// Why a document's variables cannot be read at all.
#[derive(Debug, Clone, PartialEq, Eq)]
pub enum ReadError {
    /// A record the message does not decode.
    Fig(open_pencil_fig::Error),
    /// Two records publish one library key and version, so references to it are ambiguous.
    AmbiguousResource { key: String, version: String },
}

impl From<open_pencil_fig::Error> for ReadError {
    fn from(error: open_pencil_fig::Error) -> Self {
        Self::Fig(error)
    }
}

impl core::fmt::Display for ReadError {
    fn fmt(&self, f: &mut core::fmt::Formatter<'_>) -> core::fmt::Result {
        match self {
            Self::Fig(error) => error.fmt(f),
            Self::AmbiguousResource { key, version } => {
                write!(f, "ambiguous resource {key} version {version}")
            }
        }
    }
}

impl std::error::Error for ReadError {}

/// Why one value is not read: it refuses its variable, or keeps its expression unsupported.
enum Refusal {
    Invalid(String),
    Unsupported(String),
}

type Read<T> = Result<T, Refusal>;

fn invalid<T>(reason: impl Into<String>) -> Read<T> {
    Err(Refusal::Invalid(reason.into()))
}

fn unsupported<T>(reason: impl Into<String>) -> Read<T> {
    Err(Refusal::Unsupported(reason.into()))
}

/// Resources by library key and version: an exact version, else the unversioned one, else the
/// only one (`createResourceResolver`).
#[derive(Debug, Clone, Default)]
pub struct Library {
    keys: HashMap<String, Vec<(String, Id)>>,
}

impl Library {
    fn new(resources: &[NodeChange]) -> Result<Self, ReadError> {
        let mut keys: HashMap<String, Vec<(String, Id)>> = HashMap::new();
        for resource in resources {
            let (Some(guid), Some(key)) = (resource.guid(), resource.key()) else {
                continue;
            };
            let version = resource.version().cloned().unwrap_or_default();
            let id = id_of(guid);
            let versions = keys.entry(key.clone()).or_default();
            match versions.iter_mut().find(|(known, _)| *known == version) {
                Some((_, known)) if *known != id => {
                    return Err(ReadError::AmbiguousResource {
                        key: key.clone(),
                        version,
                    });
                }
                Some(_) => {}
                None => versions.push((version, id)),
            }
        }
        Ok(Self { keys })
    }

    fn resolve(&self, guid: Option<&model::GUID>, asset: Option<&model::AssetRef>) -> Option<Id> {
        if let Some(guid) = guid {
            return Some(id_of(guid));
        }
        let asset = asset?;
        let versions = self.keys.get(asset.key.as_deref()?);
        let find = |wanted: &str| {
            versions?
                .iter()
                .find(|(version, _)| version == wanted)
                .map(|(_, id)| id.clone())
        };
        match asset.version.as_deref() {
            Some(version) if !version.is_empty() => find(version),
            _ => find("").or_else(|| match versions?.as_slice() {
                [(_, only)] => Some(only.clone()),
                _ => None,
            }),
        }
    }

    pub fn alias(&self, alias: Option<&model::VariableID>) -> Option<Id> {
        let alias = alias?;
        self.resolve(alias.guid.as_ref(), alias.asset_ref.as_deref())
    }
}

/// The curve or spring a record names, or `None` for one this version does not know.
pub(crate) fn easing_curve(name: &EasingType) -> Option<EasingCurve> {
    Some(match name {
        EasingType::InCubic => EasingCurve::InCubic,
        EasingType::OutCubic => EasingCurve::OutCubic,
        EasingType::InoutCubic => EasingCurve::InoutCubic,
        EasingType::Linear => EasingCurve::Linear,
        EasingType::InBackCubic => EasingCurve::InBackCubic,
        EasingType::OutBackCubic => EasingCurve::OutBackCubic,
        EasingType::InoutBackCubic => EasingCurve::InoutBackCubic,
        EasingType::CustomCubic => EasingCurve::CustomCubic,
        EasingType::Spring => EasingCurve::Spring,
        EasingType::GentleSpring => EasingCurve::GentleSpring,
        EasingType::CustomSpring => EasingCurve::CustomSpring,
        EasingType::SpringPresetOne => EasingCurve::SpringPresetOne,
        EasingType::SpringPresetTwo => EasingCurve::SpringPresetTwo,
        EasingType::SpringPresetThree => EasingCurve::SpringPresetThree,
        EasingType::Hold => EasingCurve::Hold,
        EasingType::EaseIn => EasingCurve::EaseIn,
        EasingType::Unlisted(_) => return None,
    })
}

fn easing(data: &EasingData) -> Read<Easing> {
    let refused = || Refusal::Invalid("Invalid easing".to_owned());
    let finite = |value: f64| value.is_finite().then_some(value).ok_or_else(refused);
    let curve = data
        .easing_type
        .as_ref()
        .and_then(easing_curve)
        .ok_or_else(refused)?;
    let value = data.easing_value.as_deref();
    let bezier = match value.and_then(|value| value.bezier_easing.as_deref()) {
        Some(bezier) => Some(CubicBezier {
            x1: finite(bezier.p1x.unwrap_or(0.0))?,
            y1: finite(bezier.p1y.unwrap_or(0.0))?,
            x2: finite(bezier.p2x.unwrap_or(0.0))?,
            y2: finite(bezier.p2y.unwrap_or(0.0))?,
        }),
        None => None,
    };
    let spring = match value.and_then(|value| value.spring_easing.as_deref()) {
        Some(spring) => {
            let positive = |value: f64| {
                (value.is_finite() && value >= 0.0)
                    .then_some(value)
                    .ok_or_else(refused)
            };
            // The mass of every spring Figma writes; a record that leaves it out has this one.
            let mass = spring.mass.unwrap_or(1.0);
            if !(mass.is_finite() && mass > 0.0) {
                return Err(refused());
            }
            Some(Spring {
                stiffness: positive(spring.stiffness.unwrap_or(0.0))?,
                damping: positive(spring.damping.unwrap_or(0.0))?,
                mass,
                kind: match &spring.spring_type {
                    None => None,
                    Some(SpringType::Normalized) => Some(SpringKind::Normalized),
                    Some(SpringType::Physical) => Some(SpringKind::Physical),
                    Some(SpringType::Unlisted(_)) => return Err(refused()),
                },
                platform: match &spring.spring_platform {
                    None => None,
                    Some(model::SpringPlatform::IosWeb) => Some(SpringPlatform::IosWeb),
                    Some(model::SpringPlatform::Android) => Some(SpringPlatform::Android),
                    Some(model::SpringPlatform::Unlisted(_)) => return Err(refused()),
                },
            })
        }
        None => None,
    };
    Ok(Easing {
        easing: curve,
        bezier,
        spring,
    })
}

/// The formula operator a saved `ExpressionFunction` is, when it is one.
fn operator(function: &ExpressionFunction) -> Option<Operator> {
    Some(match function {
        ExpressionFunction::Addition => Operator::Add,
        ExpressionFunction::Subtraction => Operator::Subtract,
        ExpressionFunction::Multiply => Operator::Multiply,
        ExpressionFunction::Divide => Operator::Divide,
        ExpressionFunction::Negate => Operator::Negate,
        ExpressionFunction::Equals => Operator::Equal,
        ExpressionFunction::NotEqual => Operator::NotEqual,
        ExpressionFunction::LessThan => Operator::Less,
        ExpressionFunction::LessThanOrEqual => Operator::LessOrEqual,
        ExpressionFunction::GreaterThan => Operator::Greater,
        ExpressionFunction::GreaterThanOrEqual => Operator::GreaterOrEqual,
        ExpressionFunction::And => Operator::And,
        ExpressionFunction::Or => Operator::Or,
        ExpressionFunction::Not => Operator::Not,
        ExpressionFunction::Stringify => Operator::Text,
        ExpressionFunction::IsTruthy => Operator::Truthy,
        ExpressionFunction::Ternary => Operator::If,
        _ => return None,
    })
}

/// A value's expression function, if it has one.
fn function_of(data: &VariableData) -> Option<&ExpressionFunction> {
    data.value
        .as_ref()?
        .expression_value
        .as_ref()?
        .expression_function
        .as_ref()
}

impl Library {
    /// One value as the scene graph holds it (`valueOf`).
    fn value(&self, data: &VariableData, depth: usize) -> Read<Value> {
        if depth > MAX_FORMULA_DEPTH {
            return invalid("Variable expression is too deeply nested");
        }
        let Some(value) = data.value.as_deref() else {
            return invalid("Missing variable value");
        };
        Ok(match data_type(data) {
            DataType::Alias => match self.alias(value.alias.as_deref()) {
                Some(id) => Value::Alias(id),
                None => return invalid("Unresolved variable alias"),
            },
            DataType::Color if let Some(color) = &value.color_value => {
                Value::Literal(Literal::Color(Color {
                    r: color.r,
                    g: color.g,
                    b: color.b,
                    a: color.a,
                }))
            }
            DataType::Boolean if let Some(value) = value.bool_value => {
                Value::Literal(Literal::Boolean(value))
            }
            DataType::String if let Some(text) = &value.text_value => {
                Value::Literal(Literal::String(text.clone()))
            }
            DataType::Float if let Some(number) = value.float_value => {
                Value::Literal(Literal::Number(number))
            }
            DataType::Easing if let Some(data) = value.easing_value.as_deref() => {
                Value::Literal(Literal::Easing(easing(data)?))
            }
            DataType::Expression => self.expression(data, depth)?,
            _ => {
                let written = data
                    .data_type
                    .as_ref()
                    .map(kiwi_name)
                    .or_else(|| data.resolved_data_type.as_ref().map(kiwi_name))
                    .unwrap_or_default();
                return invalid(format!("Unsupported variable value {written}"));
            }
        })
    }

    /// A formula, or a color composed from a color and an opacity (`expressionValue`).
    fn expression(&self, data: &VariableData, depth: usize) -> Read<Value> {
        let function = function_of(data);
        if function == Some(&ExpressionFunction::ComposeColor) {
            return self.color_expression(data);
        }
        let Some(operator) = function.and_then(operator) else {
            return match function {
                None => invalid("Missing variable expression function"),
                Some(function) => unsupported(format!(
                    "Unsupported variable expression {}",
                    kiwi_name(function)
                )),
            };
        };
        let arguments = data
            .value
            .as_ref()
            .and_then(|value| value.expression_value.as_ref())
            .and_then(|expression| expression.expression_arguments.as_ref());
        let operands = arguments
            .into_iter()
            .flatten()
            .map(|argument| {
                // A formula needs every variable it uses; one the document lacks keeps the
                // file's tree.
                let alias = argument
                    .value
                    .as_ref()
                    .and_then(|value| value.alias.as_deref());
                if data_type(argument) == DataType::Alias && self.alias(alias).is_none() {
                    return unsupported("A formula uses a variable this document lacks");
                }
                operand(self.value(argument, depth + 1)?)
            })
            .collect::<Read<Vec<_>>>()?;
        let node = FormulaNode::Operation { operator, operands };
        // Figma writes the result type; a formula of references alone would otherwise leave it
        // open.
        let written = match data.resolved_data_type.as_ref() {
            Some(VariableResolvedDataType::Float) => Some(FormulaType::Float),
            Some(VariableResolvedDataType::Boolean) => Some(FormulaType::Boolean),
            Some(VariableResolvedDataType::String) => Some(FormulaType::String),
            Some(VariableResolvedDataType::Color) => Some(FormulaType::Color),
            _ => formula::infer_type(&node, &|_| None, 0).ok().flatten(),
        };
        // Operands Figma itself would not resolve are kept as written rather than refused.
        match written {
            Some(ty) if valid_formula(ty, &node) => Ok(Value::Formula { ty, node }),
            _ => unsupported(format!("Invalid {operator:?} expression")),
        }
    }

    fn color_expression(&self, data: &VariableData) -> Read<Value> {
        let arguments = data
            .value
            .as_ref()
            .and_then(|value| value.expression_value.as_ref())
            .and_then(|expression| expression.expression_arguments.as_deref())
            .unwrap_or_default();
        let [color, opacity] = arguments else {
            return unsupported("Unsupported variable expression COMPOSE_COLOR");
        };
        // Only literal or alias operands are supported; other functions must not be flattened.
        let nested =
            |argument: &VariableData| argument.data_type == Some(VariableDataType::Expression);
        if nested(color) || nested(opacity) {
            return unsupported("Unsupported nested color expression");
        }
        let color = match self.value(color, 0)? {
            Value::Alias(id) => Operand::Alias(id),
            Value::Literal(Literal::Color(color)) if color.is_finite() => Operand::Value(color),
            _ => return invalid("Invalid color expression color"),
        };
        let opacity = match self.value(opacity, 0)? {
            Value::Alias(id) => Operand::Alias(id),
            Value::Literal(Literal::Number(opacity)) if opacity.is_finite() => {
                Operand::Value(opacity)
            }
            _ => return invalid("Invalid color expression opacity"),
        };
        Ok(Value::ComposeColor { color, opacity })
    }

    /// The variables an unsupported expression names and the modes it keys, in the order the
    /// format walks them (`mapUnsupportedExpressionReferences`).
    fn walk(&self, data: &VariableData, references: &mut Vec<Option<Id>>, modes: &mut Vec<Id>) {
        let Some(value) = data.value.as_deref() else {
            return;
        };
        if value.alias.is_some() {
            references.push(self.alias(value.alias.as_deref()));
        }
        let mut nested: Vec<&VariableData> = Vec::new();
        if let Some(arguments) = value
            .expression_value
            .as_ref()
            .and_then(|expression| expression.expression_arguments.as_ref())
        {
            nested.extend(arguments);
        }
        if let Some(colors) = value
            .color_array_value
            .as_ref()
            .and_then(|array| array.colors.as_ref())
        {
            nested.extend(colors);
        }
        if let Some(style) = value.font_style_value.as_deref() {
            nested.extend(
                [&style.as_string, &style.as_float, &style.as_variations]
                    .into_iter()
                    .filter_map(|part| part.as_deref()),
            );
        }
        for item in value
            .map_value
            .as_ref()
            .and_then(|map| map.values.as_ref())
            .into_iter()
            .flatten()
        {
            if let Some(guid) = &item.guid_key {
                modes.push(id_of(guid));
            }
            nested.extend(item.value.as_deref());
        }
        for child in nested {
            self.walk(child, references, modes);
        }
    }
}

/// An operand as a formula holds it; a color expression or an easing is not one it can.
fn operand(value: Value) -> Read<FormulaNode> {
    match value {
        Value::Literal(Literal::Easing(_)) => unsupported("Formulas do not use easings"),
        Value::Literal(literal) => Ok(FormulaNode::Literal(literal)),
        Value::Alias(id) => Ok(FormulaNode::Reference(id)),
        Value::Formula { node, .. } => Ok(node),
        Value::ComposeColor { .. } | Value::Unsupported { .. } => {
            unsupported("Unsupported nested expression")
        }
    }
}

/// Whether a formula is one the scene graph keeps (`variableFormulaSchema`): finite literals,
/// operators with their arity, no deeper than formulas nest, and operand types that fit their
/// operators wherever the tree shows them.
fn valid_formula(ty: FormulaType, node: &FormulaNode) -> bool {
    fn shaped(node: &FormulaNode, depth: usize) -> bool {
        match node {
            FormulaNode::Literal(Literal::Number(number)) => number.is_finite(),
            FormulaNode::Literal(Literal::Color(color)) => color.is_finite(),
            FormulaNode::Literal(Literal::Easing(_)) => false,
            FormulaNode::Literal(_) | FormulaNode::Reference(_) => true,
            FormulaNode::Operation { operator, operands } => {
                depth > 0
                    && operands.len() == operator.arity()
                    && operands.iter().all(|operand| shaped(operand, depth - 1))
            }
        }
    }
    shaped(node, MAX_FORMULA_DEPTH)
        && formula::infer_type(node, &|_| None, 0)
            .is_ok_and(|inferred| inferred.is_none_or(|inferred| inferred == ty))
}

fn formula_type_of(ty: VariableType) -> Option<FormulaType> {
    match ty {
        VariableType::Color => Some(FormulaType::Color),
        VariableType::Float => Some(FormulaType::Float),
        VariableType::String => Some(FormulaType::String),
        VariableType::Boolean => Some(FormulaType::Boolean),
        VariableType::Easing | VariableType::Timing => None,
    }
}

/// The variable types OpenPencil models; one it does not, such as PAINT, is not read.
fn variable_type(resource: &NodeChange) -> Option<VariableType> {
    Some(match resource.variable_resolved_type()? {
        VariableResolvedDataType::Color => VariableType::Color,
        VariableResolvedDataType::Boolean => VariableType::Boolean,
        VariableResolvedDataType::String => VariableType::String,
        VariableResolvedDataType::Float => VariableType::Float,
        VariableResolvedDataType::Easing => VariableType::Easing,
        VariableResolvedDataType::Timing => VariableType::Timing,
        _ => return None,
    })
}

/// A collection's modes as Figma lists them: by `sortPosition`, then those without one, in
/// saved order.
fn listed_modes(resource: &NodeChange) -> Vec<&model::VariableSetMode> {
    let mut modes: Vec<&model::VariableSetMode> = resource
        .variable_set_modes()
        .into_iter()
        .flatten()
        .collect();
    // An empty position is none, as the reader's `!mode.sortPosition` reads it.
    modes.sort_by_key(|mode| {
        let position = mode.sort_position.as_deref().unwrap_or_default();
        (position.is_empty(), position)
    });
    modes
}

/// What reading one document's variables builds up.
struct Reader<'r> {
    resolver: &'r Library,
    diagnostics: Vec<Diagnostic>,
}

impl Reader<'_> {
    fn collection(&mut self, resource: &NodeChange) -> Option<Collection> {
        let modes = listed_modes(resource);
        let (Some(guid), Some(first)) = (resource.guid(), modes.first()) else {
            self.refuse(resource, "missing collection identity or modes");
            return None;
        };
        let Some(default_mode_id) = first.id.as_ref().map(id_of) else {
            self.refuse(resource, "a mode without an id");
            return None;
        };
        Some(Collection {
            id: id_of(guid),
            name: resource
                .name()
                .cloned()
                .unwrap_or_else(|| "Variables".to_owned()),
            modes: modes
                .iter()
                .map(|mode| Mode {
                    id: mode.id.as_ref().map(id_of).unwrap_or_default(),
                    name: mode.name.clone().unwrap_or_default(),
                })
                .collect(),
            default_mode_id,
            deleted: resource.is_soft_deleted().unwrap_or_default(),
        })
    }

    fn variable(
        &mut self,
        resource: &NodeChange,
        collections: &HashMap<Id, Collection>,
    ) -> Option<Variable> {
        let id = resource.guid().map(id_of).unwrap_or_default();
        let Some(ty) = variable_type(resource) else {
            self.diagnostics
                .push(Diagnostic::UnsupportedType { record: id });
            return None;
        };
        // The collection a variable names by its reference, or else as its parent.
        let collection_id = match resource.variable_set_id() {
            Some(set) => self
                .resolver
                .resolve(set.guid.as_ref(), set.asset_ref.as_deref()),
            None => resource.parent_index().map(|parent| id_of(&parent.guid)),
        };
        let collection = collection_id.as_ref().and_then(|id| collections.get(id));
        let (Some(_), Some(collection)) = (resource.guid(), collection) else {
            self.refuse(resource, "unresolved collection or identity");
            return None;
        };
        match self.values(resource, ty, collection) {
            Ok(values_by_mode) => Some(Variable {
                id,
                name: resource
                    .name()
                    .cloned()
                    .unwrap_or_else(|| "Variable".to_owned()),
                ty,
                collection_id: collection.id.clone(),
                values_by_mode,
                deleted: resource.is_soft_deleted().unwrap_or_default() || collection.deleted,
            }),
            Err(reason) => {
                self.refuse(resource, &reason);
                None
            }
        }
    }

    /// A variable's value in each mode it gives one (`modeValues`).
    fn values(
        &mut self,
        resource: &NodeChange,
        ty: VariableType,
        collection: &Collection,
    ) -> Result<Vec<(Id, Value)>, String> {
        let entries = resource
            .variable_data_values()
            .and_then(|values| values.entries.as_ref())
            .filter(|entries| !entries.is_empty())
            .ok_or("Missing mode values")?;
        let record = resource.guid().map(id_of).unwrap_or_default();
        let mut values: Vec<(Id, Value)> = Vec::new();
        for entry in entries {
            let mode = entry.mode_id.as_ref().map(id_of).ok_or("Missing mode")?;
            // A file can hold a value for a mode its collection no longer has; Figma ignores it.
            if !collection.modes.iter().any(|known| known.id == mode) {
                continue;
            }
            let data = entry
                .variable_data
                .as_deref()
                .ok_or("Missing variable value")?;
            let read = self.resolver.value(data, 0).and_then(|value| match value {
                // Formulas compute colors, numbers, text and booleans; one held by a timing or an
                // easing is kept as the file wrote it.
                Value::Formula { .. } if formula_type_of(ty).is_none() => {
                    unsupported("A formula cannot give an easing or a timing")
                }
                value => Ok(value),
            });
            let value = match read {
                Ok(value) => value,
                Err(Refusal::Invalid(reason)) => return Err(reason),
                Err(Refusal::Unsupported(reason)) => {
                    let (mut references, mut modes) = (Vec::new(), Vec::new());
                    self.resolver.walk(data, &mut references, &mut modes);
                    self.diagnostics.push(Diagnostic::UnsupportedExpression {
                        record: record.clone(),
                        mode: mode.clone(),
                        reason,
                    });
                    Value::Unsupported {
                        function: function_of(data).map(kiwi_name).unwrap_or_default(),
                        references,
                        modes,
                    }
                }
            };
            if let Value::Formula { ty: given, .. } = &value
                && Some(*given) != formula_type_of(ty)
            {
                return Err(format!("Expression result type does not match {ty:?}"));
            }
            match values.iter_mut().find(|(known, _)| *known == mode) {
                Some((_, known)) => *known = value,
                None => values.push((mode, value)),
            }
        }
        if values.is_empty() {
            return Err("Missing mode values".to_owned());
        }
        Ok(values)
    }

    fn refuse(&mut self, resource: &NodeChange, reason: &str) {
        self.diagnostics.push(Diagnostic::Unsupported {
            record: resource.guid().map(id_of).unwrap_or_default(),
            reason: reason.to_owned(),
        });
    }
}

impl Variables {
    /// The variable a reference names: by its GUID, else by its library key and version among
    /// the variables the document publishes (`variableIdOf`).
    pub fn reference(&self, alias: &model::VariableID) -> Option<Id> {
        self.library.alias(Some(alias))
    }

    /// A document's collections and variables (`materializeVariableResources`), and what it
    /// leaves out of them or reads only in part.
    pub fn read(document: &Document) -> Result<(Self, Vec<Diagnostic>), ReadError> {
        let ids = &document.index.ids;
        let resources = document
            .index
            .records
            .iter_enumerated()
            .filter(|(_, record)| record.ty == ids.variable || record.ty == ids.variable_set)
            .map(|(id, _)| document.record(id))
            .collect::<Result<Vec<NodeChange>, _>>()?;
        let resolver = Library::new(&resources)?;
        let mut reader = Reader {
            resolver: &resolver,
            diagnostics: Vec::new(),
        };
        let collections: HashMap<Id, Collection> = resources
            .iter()
            .filter(|resource| resource.r#type() == Some(&model::NodeType::VariableSet))
            .filter_map(|resource| reader.collection(resource))
            .map(|collection| (collection.id.clone(), collection))
            .collect();
        let variables: Vec<Variable> = resources
            .iter()
            .filter(|resource| resource.r#type() == Some(&model::NodeType::Variable))
            .filter_map(|resource| reader.variable(resource, &collections))
            .collect();
        Ok((
            Self {
                library: resolver.clone(),
                ..Self::new(collections.into_values(), variables)
            },
            reader.diagnostics,
        ))
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    fn mode(id: u32, position: Option<&str>) -> model::VariableSetMode {
        model::VariableSetMode {
            id: Some(model::GUID {
                session_id: 1,
                local_id: id,
            }),
            sort_position: position.map(str::to_owned),
            ..Default::default()
        }
    }

    #[test]
    fn lists_modes_with_an_empty_sort_position_after_positioned_ones() {
        let mut collection = NodeChange::default();
        collection.set_variable_set_modes(Some(vec![
            mode(10, Some("")),
            mode(11, None),
            mode(12, Some("b")),
            mode(13, Some("a")),
        ]));
        let listed: Vec<u32> = listed_modes(&collection)
            .iter()
            .filter_map(|mode| mode.id.as_ref().map(|id| id.local_id))
            .collect();
        assert_eq!(listed, [13, 12, 10, 11]);
    }
}
