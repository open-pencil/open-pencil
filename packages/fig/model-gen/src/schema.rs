//! Kiwi's text schema (`fig.kiwi`): `enum`, `struct`, and `message` definitions, as the
//! TypeScript parser in `packages/kiwi/src/schema-runtime/parser.ts` reads and checks them.

use std::collections::{HashMap, HashSet};

#[derive(Clone, Copy, PartialEq, Eq)]
pub enum Kind {
    Enum,
    Struct,
    Message,
}

pub struct Field {
    pub name: String,
    /// The field's type; an enum member has none.
    pub ty: Option<String>,
    pub is_array: bool,
    /// The field's ID in a message, a member's value in an enum, its position in a struct.
    pub value: i32,
}

pub struct Definition {
    pub name: String,
    pub kind: Kind,
    pub fields: Vec<Field>,
}

/// The schema's tokens: identifiers, integers, `=`, `;`, `{`, `}`, `[]`, and `[deprecated]`.
fn tokens(text: &str) -> Result<Vec<&str>, String> {
    let mut found = Vec::new();
    let mut rest = text;
    while let Some(first) = rest.chars().next() {
        let length = if first.is_whitespace() {
            rest.find(|c: char| !c.is_whitespace())
                .unwrap_or(rest.len())
        } else if rest.starts_with("//") {
            rest.find('\n').unwrap_or(rest.len())
        } else if rest.starts_with("[deprecated]") {
            "[deprecated]".len()
        } else if rest.starts_with("[]") || "=;{}".contains(first) {
            if first == '[' { 2 } else { 1 }
        } else if first.is_ascii_alphanumeric() || first == '_' || first == '-' {
            1 + rest[1..]
                .find(|c: char| !(c.is_ascii_alphanumeric() || c == '_'))
                .unwrap_or(rest.len() - 1)
        } else {
            return Err(format!("unexpected {first:?} in the schema"));
        };
        let (token, after) = rest.split_at(length);
        if !token.starts_with(|c: char| c.is_whitespace()) && !token.starts_with("//") {
            found.push(token);
        }
        rest = after;
    }
    Ok(found)
}

struct Parser<'t> {
    tokens: Vec<&'t str>,
    at: usize,
}

impl<'t> Parser<'t> {
    fn peek(&self) -> Option<&'t str> {
        self.tokens.get(self.at).copied()
    }

    /// Takes the next token when it is `token`.
    fn eat(&mut self, token: &str) -> bool {
        let found = self.peek() == Some(token);
        if found {
            self.at += 1;
        }
        found
    }

    fn expect(&mut self, token: &str) -> Result<(), String> {
        if self.eat(token) {
            Ok(())
        } else {
            Err(self.unexpected(token))
        }
    }

    fn identifier(&mut self) -> Result<&'t str, String> {
        match self.peek() {
            Some(token) if token.starts_with(|c: char| c.is_ascii_alphabetic() || c == '_') => {
                self.at += 1;
                Ok(token)
            }
            _ => Err(self.unexpected("an identifier")),
        }
    }

    fn integer(&mut self) -> Result<i32, String> {
        match self.peek().map(|token| (token, token.parse::<i32>())) {
            Some((_, Ok(value))) => {
                self.at += 1;
                Ok(value)
            }
            _ => Err(self.unexpected("an integer")),
        }
    }

    fn unexpected(&self, expected: &str) -> String {
        format!(
            "expected {expected}, found {:?} (token {})",
            self.peek().unwrap_or("the end"),
            self.at
        )
    }

    fn field(&mut self, kind: Kind, position: usize) -> Result<Field, String> {
        let (ty, is_array) = if kind == Kind::Enum {
            (None, false)
        } else {
            let ty = self.identifier()?.to_owned();
            (Some(ty), self.eat("[]"))
        };
        let name = self.identifier()?.to_owned();
        let value = if kind == Kind::Struct {
            i32::try_from(position + 1).map_err(|_| self.unexpected("fewer fields"))?
        } else {
            self.expect("=")?;
            self.integer()?
        };
        if self.eat("[deprecated]") && kind != Kind::Message {
            return Err(format!("only a message field can be deprecated: {name}"));
        }
        self.expect(";")?;
        Ok(Field {
            name,
            ty,
            is_array,
            value,
        })
    }
}

/// The schema's definitions in the order it gives them.
pub fn parse(text: &str) -> Result<Vec<Definition>, String> {
    let mut parser = Parser {
        tokens: tokens(text)?,
        at: 0,
    };
    let mut definitions = Vec::new();
    while parser.peek().is_some() {
        let kind = match parser.identifier()? {
            "enum" => Kind::Enum,
            "struct" => Kind::Struct,
            "message" => Kind::Message,
            other => return Err(format!("expected a definition, found {other:?}")),
        };
        let name = parser.identifier()?.to_owned();
        parser.expect("{")?;
        let mut fields = Vec::new();
        while !parser.eat("}") {
            fields.push(parser.field(kind, fields.len())?);
        }
        definitions.push(Definition { name, kind, fields });
    }
    verify(&definitions)?;
    Ok(definitions)
}

const NATIVE: &[&str] = &[
    "bool", "byte", "float", "int", "int64", "string", "uint", "uint64",
];

/// The checks `verify` in the TypeScript parser makes: every type defined once and every field's
/// type defined, field IDs positive and distinct, and no struct inside itself.
fn verify(definitions: &[Definition]) -> Result<(), String> {
    let mut by_name: HashMap<&str, &Definition> = HashMap::new();
    for definition in definitions {
        let name = definition.name.as_str();
        if NATIVE.contains(&name) || by_name.insert(name, definition).is_some() {
            return Err(format!("the type {name} is defined twice"));
        }
        if name == "ByteBuffer" || name == "package" {
            return Err(format!("the type name {name} is reserved"));
        }
    }
    for definition in definitions
        .iter()
        .filter(|definition| definition.kind != Kind::Enum)
    {
        let mut ids = HashSet::new();
        for field in &definition.fields {
            let ty = field.ty.as_deref().unwrap_or_default();
            if !NATIVE.contains(&ty) && !by_name.contains_key(ty) {
                return Err(format!(
                    "the type {ty} of {}.{} is not defined",
                    definition.name, field.name
                ));
            }
            if field.value <= 0 || !ids.insert(field.value) {
                return Err(format!(
                    "the id {} of {}.{} is used twice or not positive",
                    field.value, definition.name, field.name
                ));
            }
        }
    }
    let mut done = HashSet::new();
    for definition in definitions {
        nesting(definition, &by_name, &mut Vec::new(), &mut done)?;
    }
    Ok(())
}

/// Fails on a struct that holds itself in place, which no value could; an array or a message
/// may hold its own type.
fn nesting<'d>(
    definition: &'d Definition,
    by_name: &HashMap<&str, &'d Definition>,
    open: &mut Vec<&'d str>,
    done: &mut HashSet<&'d str>,
) -> Result<(), String> {
    let name = definition.name.as_str();
    if definition.kind != Kind::Struct || done.contains(name) {
        return Ok(());
    }
    if open.contains(&name) {
        return Err(format!("the struct {name} holds itself"));
    }
    open.push(name);
    for field in definition.fields.iter().filter(|field| !field.is_array) {
        if let Some(inner) = field.ty.as_deref().and_then(|ty| by_name.get(ty)) {
            nesting(inner, by_name, open, done)?;
        }
    }
    open.pop();
    done.insert(name);
    Ok(())
}

#[cfg(test)]
mod tests {
    use super::*;

    fn refusal(schema: &str) -> String {
        parse(schema).err().unwrap_or_default()
    }

    #[test]
    fn reads_definitions_with_their_field_ids() {
        let schema = "enum Kind { A = 0; B = 1; }\nstruct Point { float x; float y; }\n\
            message Node { Kind kind = 1; Point[] points = 3; Node[] children = 2 [deprecated]; }";
        let definitions = parse(schema).unwrap();
        let node = &definitions[2];
        assert_eq!(
            node.fields
                .iter()
                .map(|field| field.value)
                .collect::<Vec<_>>(),
            [1, 3, 2]
        );
        assert!(node.fields[1].is_array);
        assert_eq!(definitions[1].fields[1].value, 2);
    }

    #[test]
    fn refuses_a_message_field_id_used_twice_or_not_positive() {
        assert!(refusal("message A { int x = 1; int y = 1; }").contains("used twice"));
        assert!(refusal("message A { int x = 0; }").contains("not positive"));
    }

    #[test]
    fn refuses_a_struct_inside_itself_but_not_a_message_or_an_array() {
        assert!(refusal("struct Loop { Loop next; }").contains("holds itself"));
        assert!(refusal("struct A { B b; } struct B { A a; }").contains("holds itself"));
        assert!(parse("struct Tree { Tree[] children; } message List { List next = 1; }").is_ok());
    }

    #[test]
    fn refuses_an_undefined_or_twice_defined_type() {
        assert!(refusal("message A { Missing x = 1; }").contains("not defined"));
        assert!(refusal("struct A { int x; } struct A { int y; }").contains("defined twice"));
    }
}
