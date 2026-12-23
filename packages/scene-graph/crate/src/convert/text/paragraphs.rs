//! The paragraph styles a text stores, one line per paragraph (`importParagraphStyles`).

use open_pencil_fig::model::{LineType, NodeChange, TextLineData};
use serde::Serialize;

/// Figma nests list items at most this deep, and at least one level.
const MAX_LIST_INDENTATION: i32 = 5;

#[derive(Debug, Clone, PartialEq, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct Paragraph {
    pub list_type: &'static str,
    pub indentation: i32,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub checked: Option<bool>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub list_spacing: Option<f64>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub paragraph_spacing: Option<f64>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub paragraph_indent: Option<f64>,
}

impl Paragraph {
    fn of(line: &TextLineData, styles: &[NodeChange]) -> Self {
        let list_type = match line.line_type {
            Some(LineType::OrderedList) => "ORDERED",
            Some(LineType::UnorderedList) => "UNORDERED",
            Some(LineType::Checklist) => "CHECKLIST",
            _ => "NONE",
        };
        let level = line.indentation_level.unwrap_or(0);
        // A line's style holds the paragraph's own spacing; style 0 is the text's.
        let style = line
            .style_id
            .and_then(|id| u32::try_from(id).ok())
            .filter(|id| *id != 0)
            .and_then(|id| styles.iter().rfind(|style| style.style_id() == Some(id)));
        Self {
            list_type,
            // Plain paragraphs keep the level the file stores.
            indentation: if list_type == "NONE" {
                level
            } else {
                level.clamp(1, MAX_LIST_INDENTATION)
            },
            checked: (list_type == "CHECKLIST" && line.is_line_checked == Some(true))
                .then_some(true),
            list_spacing: style.and_then(NodeChange::list_spacing),
            paragraph_spacing: style.and_then(NodeChange::paragraph_spacing),
            paragraph_indent: style.and_then(NodeChange::paragraph_indent),
        }
    }

    fn is_plain(&self) -> bool {
        self.list_type == "NONE"
            && self.indentation == 0
            && self.list_spacing.is_none()
            && self.paragraph_spacing.is_none()
            && self.paragraph_indent.is_none()
    }
}

/// Every paragraph's style, without the plain ones at the end.
pub(super) fn paragraphs(lines: &[TextLineData], styles: &[NodeChange]) -> Vec<Paragraph> {
    let mut paragraphs: Vec<Paragraph> = lines
        .iter()
        .map(|line| Paragraph::of(line, styles))
        .collect();
    while paragraphs.last().is_some_and(Paragraph::is_plain) {
        paragraphs.pop();
    }
    paragraphs
}
