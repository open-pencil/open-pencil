//! A slide's notes, which Figma saves as its text editor's document.

use serde::Deserialize;
use serde_with::rust::unwrap_or_skip;

#[derive(Deserialize)]
struct Notes {
    root: Node,
}

/// The parts of the editor's nodes that hold their text.
#[derive(Deserialize)]
struct Node {
    #[serde(
        default,
        rename = "type",
        deserialize_with = "unwrap_or_skip::deserialize"
    )]
    kind: Option<String>,
    #[serde(default, deserialize_with = "unwrap_or_skip::deserialize")]
    text: Option<String>,
    #[serde(default, deserialize_with = "unwrap_or_skip::deserialize")]
    children: Option<Vec<Self>>,
}

impl Node {
    fn is_list(&self) -> bool {
        self.kind.as_deref() == Some("list")
    }

    fn children(&self) -> &[Self] {
        self.children.as_deref().unwrap_or_default()
    }

    fn text(&self) -> String {
        if self.kind.as_deref() == Some("linebreak") {
            return "\n".to_owned();
        }
        self.text
            .clone()
            .unwrap_or_else(|| self.children().iter().map(Self::text).collect())
    }

    /// A line for each block; a list's items, nested ones too, are blocks.
    fn lines(&self) -> Vec<String> {
        let mut lines = Vec::new();
        for child in self.children() {
            if child.is_list() {
                lines.extend(child.lines());
                continue;
            }
            let (lists, inline): (Vec<&Self>, Vec<&Self>) =
                child.children().iter().partition(|node| node.is_list());
            if lists.is_empty() {
                lines.push(child.text());
                continue;
            }
            let text: String = inline.into_iter().map(Self::text).collect();
            if !text.is_empty() {
                lines.push(text);
            }
            lines.extend(lists.into_iter().flat_map(Self::lines));
        }
        lines
    }
}

/// The notes as plain text, or `None` for a value that is not such a document.
pub(super) fn plain(saved: &str) -> Option<String> {
    let notes: Notes = serde_json::from_str(saved).ok()?;
    Some(notes.root.lines().join("\n"))
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn gives_each_block_and_nested_item_a_line() {
        let saved = r#"{"root":{"children":[
            {"type":"paragraph","children":[{"text":"One"},{"type":"linebreak"},{"text":"Two"}]},
            {"type":"list","children":[{"type":"listitem","children":[
                {"text":"Item"},
                {"type":"list","children":[{"type":"listitem","children":[{"text":"Nested"}]}]}
            ]}]}
        ]}}"#;
        assert_eq!(plain(saved).as_deref(), Some("One\nTwo\nItem\nNested"));
        assert_eq!(plain("One"), None);
    }
}
