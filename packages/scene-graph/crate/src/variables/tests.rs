//! Resolution cases from `packages/scene-graph/tests/variables/`, written as the trees a file
//! stores rather than as formula text.

use super::formula::FormulaNode::{self, Literal as Lit, Operation, Reference};
use super::*;

fn mode(id: &str) -> Mode {
    Mode {
        id: id.to_owned(),
        name: id.to_owned(),
    }
}

fn collection(id: &str, modes: &[&str]) -> Collection {
    Collection {
        id: id.to_owned(),
        name: id.to_owned(),
        modes: modes.iter().map(|id| mode(id)).collect(),
        default_mode_id: modes[0].to_owned(),
        deleted: false,
        hidden_from_publishing: false,
    }
}

fn variable(id: &str, ty: VariableType, collection: &str, values: Vec<(&str, Value)>) -> Variable {
    Variable {
        id: id.to_owned(),
        name: id.to_owned(),
        ty,
        collection_id: collection.to_owned(),
        values_by_mode: values
            .into_iter()
            .map(|(mode, value)| (mode.to_owned(), value))
            .collect(),
        deleted: false,
    }
}

fn number(value: f64) -> Value {
    Value::Literal(Literal::Number(value))
}

fn color(r: f64, g: f64, b: f64, a: f64) -> Color {
    Color { r, g, b, a }
}

fn alias(id: &str) -> Value {
    Value::Alias(id.to_owned())
}

fn op(operator: Operator, operands: Vec<FormulaNode>) -> FormulaNode {
    Operation { operator, operands }
}

fn reference(id: &str) -> FormulaNode {
    Reference(id.to_owned())
}

fn text(value: &str) -> FormulaNode {
    Lit(Literal::String(value.to_owned()))
}

fn float(value: f64) -> FormulaNode {
    Lit(Literal::Number(value))
}

fn truth(value: bool) -> FormulaNode {
    Lit(Literal::Boolean(value))
}

/// Colors and Opacity collections, a base color, an opacity amount, and a color composed of them.
fn composed() -> Vec<Variable> {
    vec![
        variable(
            "base",
            VariableType::Color,
            "colors",
            vec![
                (
                    "day",
                    Value::Literal(Literal::Color(color(1.0, 0.0, 0.0, 1.0))),
                ),
                (
                    "night",
                    Value::Literal(Literal::Color(color(0.0, 0.0, 1.0, 1.0))),
                ),
            ],
        ),
        variable(
            "amount",
            VariableType::Float,
            "opacity",
            vec![("soft", number(20.0)), ("strong", number(80.0))],
        ),
        variable(
            "derived",
            VariableType::Color,
            "colors",
            vec![(
                "day",
                Value::ComposeColor {
                    color: Operand::Alias("base".to_owned()),
                    opacity: Operand::Alias("amount".to_owned()),
                },
            )],
        ),
    ]
}

fn with(variables: Vec<Variable>) -> Variables {
    Variables::new(
        [
            collection("colors", &["day", "night"]),
            collection("opacity", &["soft", "strong"]),
            collection("tokens", &["base"]),
        ],
        variables,
    )
}

#[test]
fn composes_a_color_from_operands_in_their_own_collections_modes() {
    let variables = with(composed());
    assert_eq!(
        variables.resolve("derived", None),
        Some(Literal::Color(color(1.0, 0.0, 0.0, 0.2)))
    );
    // A mode for the colors leaves the opacity collection in its default.
    assert_eq!(
        variables.resolve("derived", Some("night")),
        Some(Literal::Color(color(0.0, 0.0, 1.0, 0.2)))
    );
    let node_modes = |collection: &str| match collection {
        "colors" => "night".to_owned(),
        _ => "strong".to_owned(),
    };
    assert_eq!(
        variables.resolve_in("derived", &node_modes, &mut Memo::new()),
        Some(Literal::Color(color(0.0, 0.0, 1.0, 0.8)))
    );
}

#[test]
fn leaves_cycles_missing_variables_wrong_types_and_nonfinite_values_unresolved() {
    let strictly = |variables: &Variables| {
        let defaults = |collection: &str| variables.default_mode(collection).to_owned();
        variables.resolve_strictly("derived", &defaults, &mut Memo::new())
    };
    let changed = |id: &str, value: Value| {
        let mut list = composed();
        for variable in &mut list {
            if variable.id == id {
                variable.values_by_mode[0].1 = value.clone();
            }
        }
        with(list)
    };

    let cycle = changed("base", alias("derived"));
    assert_eq!(cycle.resolve("derived", None), None);
    assert!(matches!(
        strictly(&cycle),
        Err(Error::Resolution {
            code: Code::Cycle,
            ..
        })
    ));

    let wrong = changed("base", Value::Literal(Literal::String("red".to_owned())));
    assert_eq!(wrong.resolve("derived", None), None);
    assert!(matches!(
        strictly(&wrong),
        Err(Error::Resolution {
            code: Code::Type,
            ..
        })
    ));

    let infinite = changed("amount", number(f64::INFINITY));
    assert_eq!(infinite.resolve("derived", None), None);

    let clear = changed("amount", number(0.0));
    assert_eq!(
        clear.resolve("derived", None),
        Some(Literal::Color(color(1.0, 0.0, 0.0, 0.0)))
    );

    let gone = with(composed().into_iter().filter(|v| v.id != "base").collect());
    assert_eq!(gone.resolve("derived", None), None);
    assert!(matches!(
        strictly(&gone),
        Err(Error::Resolution {
            code: Code::MissingVariable,
            ..
        })
    ));
}

/// A variable of each type to refer to, and `formula` as a variable of type `ty`.
fn formula(ty: FormulaType, node: FormulaNode) -> Option<Literal> {
    let variable_type = match ty {
        FormulaType::Color => VariableType::Color,
        FormulaType::Float => VariableType::Float,
        FormulaType::String => VariableType::String,
        FormulaType::Boolean => VariableType::Boolean,
    };
    let literal = |id: &str, ty: VariableType, value: Literal| {
        variable(id, ty, "tokens", vec![("base", Value::Literal(value))])
    };
    let variables = Variables::new(
        [collection("tokens", &["base"])],
        [
            literal("count", VariableType::Float, Literal::Number(3.0)),
            literal("width", VariableType::Float, Literal::Number(640.0)),
            literal("dark", VariableType::Boolean, Literal::Boolean(true)),
            literal(
                "name",
                VariableType::String,
                Literal::String("Ada".to_owned()),
            ),
            literal(
                "ink",
                VariableType::Color,
                Literal::Color(color(0.0, 0.0, 0.0, 1.0)),
            ),
            variable(
                "derived",
                variable_type,
                "tokens",
                vec![("base", Value::Formula { ty, node })],
            ),
        ],
    );
    variables.resolve("derived", None)
}

fn string(value: &str) -> Option<Literal> {
    Some(Literal::String(value.to_owned()))
}

// What Figma resolved for each, pasted into Figma desktop on 2026-10-20 (`functions.test.ts`).
#[test]
fn text_formulas_give_what_figma_gives() {
    let call = |operator, operand| op(operator, vec![operand]);
    for (node, expected) in [
        (call(Operator::Text, float(1.5)), "1.50"),
        (call(Operator::Text, float(0.125)), "0.12"),
        (call(Operator::Text, float(100.0)), "100"),
        (call(Operator::Text, truth(true)), "true"),
        (call(Operator::Text, text("abc")), "abc"),
        (op(Operator::Add, vec![text("a"), text("b")]), "ab"),
        (op(Operator::Add, vec![text("a"), float(1.5)]), "a1.50"),
        (op(Operator::Add, vec![float(1.0), text("b")]), "1b"),
        (op(Operator::Add, vec![truth(true), text("x")]), "truex"),
        (
            op(
                Operator::Add,
                vec![call(Operator::Text, reference("count")), text(" items")],
            ),
            "3 items",
        ),
        (
            op(
                Operator::If,
                vec![reference("dark"), text("Dark"), text("Light")],
            ),
            "Dark",
        ),
    ] {
        assert_eq!(formula(FormulaType::String, node), string(expected));
    }
}

#[test]
fn if_picks_a_number_a_variable_or_a_color() {
    assert_eq!(
        formula(
            FormulaType::Float,
            op(
                Operator::If,
                vec![
                    op(Operator::Greater, vec![reference("width"), float(600.0)]),
                    op(Operator::Multiply, vec![reference("count"), float(2.0)]),
                    float(0.0),
                ],
            ),
        ),
        Some(Literal::Number(6.0))
    );
    assert_eq!(
        formula(
            FormulaType::Color,
            op(
                Operator::If,
                vec![
                    reference("dark"),
                    reference("ink"),
                    Lit(Literal::Color(color(1.0, 1.0, 1.0, 1.0))),
                ],
            ),
        ),
        Some(Literal::Color(color(0.0, 0.0, 0.0, 1.0)))
    );
}

#[test]
fn refuses_division_by_zero_mismatched_operands_and_the_wrong_result_type() {
    let divided = op(Operator::Divide, vec![reference("count"), float(0.0)]);
    assert_eq!(formula(FormulaType::Float, divided), None);
    let mismatched = op(Operator::Subtract, vec![reference("name"), float(1.0)]);
    assert_eq!(formula(FormulaType::Float, mismatched), None);
    let text_given = op(Operator::Text, vec![reference("count")]);
    assert_eq!(formula(FormulaType::Float, text_given), None);
}

#[test]
fn stops_a_chain_of_aliases_longer_than_formulas_nest() {
    let chain: Vec<Variable> = (0..=MAX_CHAIN)
        .map(|at| {
            let value = if at == MAX_CHAIN {
                number(1.0)
            } else {
                alias(&format!("v{}", at + 1))
            };
            variable(
                &format!("v{at}"),
                VariableType::Float,
                "tokens",
                vec![("base", value)],
            )
        })
        .collect();
    let variables = Variables::new([collection("tokens", &["base"])], chain);
    assert_eq!(variables.resolve("v0", None), None);
    assert_eq!(variables.resolve("v1", None), Some(Literal::Number(1.0)));
}

/// One more variable than an alias chain may follow.
const MAX_CHAIN: usize = formula::MAX_FORMULA_DEPTH;

#[test]
fn reads_a_mode_without_a_value_as_the_default_then_the_first() {
    let variables = Variables::new(
        [collection("colors", &["day", "night", "dusk"])],
        [
            variable(
                "a",
                VariableType::Float,
                "colors",
                vec![("night", number(2.0)), ("day", number(1.0))],
            ),
            variable(
                "b",
                VariableType::Float,
                "colors",
                vec![("night", number(2.0))],
            ),
        ],
    );
    assert_eq!(
        variables.resolve("a", Some("dusk")),
        Some(Literal::Number(1.0))
    );
    assert_eq!(
        variables.resolve("b", Some("dusk")),
        Some(Literal::Number(2.0))
    );
}

#[test]
fn holds_only_the_modes_a_collection_has_and_every_mode_of_one_it_lacks() {
    let variables = Variables::new([collection("theme", &["light", "dark"])], Vec::new());
    assert!(variables.holds_mode("theme", "dark"));
    assert!(!variables.holds_mode("theme", "removed"));
    assert!(variables.holds_mode("library", "any"));
}
