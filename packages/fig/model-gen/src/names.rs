//! Rust spellings of Kiwi schema names.

use proc_macro2::{Ident, Span};

/// The message every record is, and the one the model is generated from.
pub const ROOT: &str = "NodeChange";

const KEYWORDS: &[&str] = &[
    "as", "break", "const", "continue", "crate", "else", "enum", "extern", "false", "fn", "for",
    "if", "impl", "in", "let", "loop", "match", "mod", "move", "mut", "pub", "ref", "return",
    "self", "static", "struct", "super", "trait", "true", "type", "unsafe", "use", "where",
    "while", "async", "await", "dyn", "abstract", "become", "box", "do", "final", "macro",
    "override", "priv", "typeof", "unsized", "virtual", "yield", "try", "gen",
];

/// The Rust type of a Kiwi primitive. Arithmetic on Kiwi's 32-bit floats is done in 64 bits, as
/// the TypeScript reader does it.
pub fn primitive(name: &str) -> Option<&'static str> {
    Some(match name {
        "bool" => "bool",
        "byte" => "u8",
        "int" => "i32",
        "uint" => "u32",
        "float" => "f64",
        "string" => "String",
        "int64" => "i64",
        "uint64" => "u64",
        _ => return None,
    })
}

/// `styleIdForFill` as `style_id_for_fill`, `symbolID` as `symbol_id`, `characterStyleIDs` as
/// `character_style_ids`, `rotation3DValue` as `rotation3d_value`.
pub fn snake(name: &str) -> String {
    let mut chars: Vec<char> = name.replace("IDs", "Ids").chars().collect();
    // A digit followed by a capital that ends a word joins the digit's word: `3D` before `Value`.
    let mut at = 0;
    while at + 1 < chars.len() {
        let ends_word = chars.get(at + 2).is_none_or(|&next| {
            next.is_ascii_uppercase() && chars.get(at + 3).is_some_and(char::is_ascii_lowercase)
        });
        if chars[at].is_ascii_digit() && chars[at + 1].is_ascii_uppercase() && ends_word {
            chars[at + 1] = chars[at + 1].to_ascii_lowercase();
            at += 2;
        } else {
            at += 1;
        }
    }
    let mut words = String::with_capacity(chars.len() + 8);
    for (at, &c) in chars.iter().enumerate() {
        let before = at.checked_sub(1).map(|before| chars[before]);
        let after = chars.get(at + 1).copied();
        if c.is_ascii_uppercase() {
            // `HTMLText`: a capital run ends before its last capital when a lowercase follows.
            let run_ends = before.is_some_and(|b| b.is_ascii_uppercase())
                && after.is_some_and(|a| a.is_ascii_lowercase());
            let word_starts = before.is_some_and(|b| b.is_ascii_lowercase() || b.is_ascii_digit());
            if run_ends || word_starts {
                words.push('_');
            }
        }
        words.push(c.to_ascii_lowercase());
    }
    words
}

/// `PASS_THROUGH` as `PassThrough`.
pub fn pascal(name: &str) -> String {
    name.to_ascii_lowercase()
        .split('_')
        .map(|part| {
            let mut chars = part.chars();
            chars.next().map_or_else(String::new, |first| {
                first.to_ascii_uppercase().to_string() + chars.as_str()
            })
        })
        .collect()
}

/// A field's identifier, raw where it is a keyword: `r#type`.
pub fn member(name: &str) -> Ident {
    let field = snake(name);
    if KEYWORDS.contains(&field.as_str()) {
        Ident::new_raw(&field, Span::call_site())
    } else {
        Ident::new(&field, Span::call_site())
    }
}

/// A field's name without `r#`, for the names built from it (`set_type`).
pub fn plain(name: &str) -> String {
    snake(name)
}

pub fn ident(name: &str) -> Ident {
    Ident::new(name, Span::call_site())
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn spells_fields_as_the_typescript_generator_did() {
        for (kiwi, rust) in [
            ("styleIdForFill", "style_id_for_fill"),
            ("symbolID", "symbol_id"),
            ("characterStyleIDs", "character_style_ids"),
            ("rotation3DValue", "rotation3d_value"),
            ("guidTag", "guid_tag"),
            ("HTMLText", "html_text"),
            ("x", "x"),
            ("m00", "m00"),
        ] {
            assert_eq!(snake(kiwi), rust, "{kiwi}");
        }
        assert_eq!(pascal("PASS_THROUGH"), "PassThrough");
        assert_eq!(pascal(&snake("styleIdForFill")), "StyleIdForFill");
        assert_eq!(member("type").to_string(), "r#type");
    }
}
