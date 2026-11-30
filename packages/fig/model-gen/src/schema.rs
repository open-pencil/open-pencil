//! Kiwi's text schema (`fig.kiwi`): `enum`, `struct`, and `message` definitions, as the
//! TypeScript parser in `packages/kiwi/src/schema-runtime/parser.ts` reads them.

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

    fn integer(&mut self) -> Result<(), String> {
        match self.peek() {
            Some(token) if token.trim_start_matches('-').parse::<u32>().is_ok() => {
                self.at += 1;
                Ok(())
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

    fn field(&mut self, kind: Kind) -> Result<Field, String> {
        let (ty, is_array) = if kind == Kind::Enum {
            (None, false)
        } else {
            let ty = self.identifier()?.to_owned();
            (Some(ty), self.eat("[]"))
        };
        let name = self.identifier()?.to_owned();
        if kind != Kind::Struct {
            self.expect("=")?;
            self.integer()?;
        }
        self.eat("[deprecated]");
        self.expect(";")?;
        Ok(Field { name, ty, is_array })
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
            fields.push(parser.field(kind)?);
        }
        definitions.push(Definition { name, kind, fields });
    }
    Ok(definitions)
}
