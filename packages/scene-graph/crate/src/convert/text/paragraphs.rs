//! The paragraph styles a text stores, one line per paragraph (`importParagraphStyles`).

use std::collections::HashMap;

use open_pencil_fig::model::{LineType, NodeChange, TextLineData};
use serde::Serialize;
use serde_with::skip_serializing_none;

use crate::records::styles_by_id;

/// Figma nests list items at most this deep, and at least one level.
const MAX_LIST_INDENTATION: i32 = 5;

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize)]
#[serde(rename_all = "SCREAMING_SNAKE_CASE")]
pub enum ListType {
    None,
    Ordered,
    Unordered,
    Checklist,
}

#[skip_serializing_none]
#[derive(Debug, Clone, PartialEq, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct Paragraph {
    pub list_type: ListType,
    pub indentation: i32,
    pub checked: Option<bool>,
    pub list_spacing: Option<f64>,
    pub paragraph_spacing: Option<f64>,
    pub paragraph_indent: Option<f64>,
}

impl Paragraph {
    fn of(line: &TextLineData, styles: &HashMap<u32, &NodeChange>) -> Self {
        let list_type = match line.line_type {
            Some(LineType::OrderedList) => ListType::Ordered,
            Some(LineType::UnorderedList) => ListType::Unordered,
            Some(LineType::Checklist) => ListType::Checklist,
            _ => ListType::None,
        };
        let level = line.indentation_level.unwrap_or(0);
        // A line's style holds the paragraph's own spacing; style 0 is the text's.
        let style = line
            .style_id
            .and_then(|id| u32::try_from(id).ok())
            .filter(|id| *id != 0)
            .and_then(|id| styles.get(&id));
        Self {
            list_type,
            // Plain paragraphs keep the level the file stores.
            indentation: if list_type == ListType::None {
                level
            } else {
                level.clamp(1, MAX_LIST_INDENTATION)
            },
            checked: (list_type == ListType::Checklist && line.is_line_checked == Some(true))
                .then_some(true),
            list_spacing: style.and_then(|style| style.list_spacing()),
            paragraph_spacing: style.and_then(|style| style.paragraph_spacing()),
            paragraph_indent: style.and_then(|style| style.paragraph_indent()),
        }
    }

    fn is_plain(&self) -> bool {
        self.list_type == ListType::None
            && self.indentation == 0
            && self.list_spacing.is_none()
            && self.paragraph_spacing.is_none()
            && self.paragraph_indent.is_none()
    }
}

/// Every paragraph's style, without the plain ones at the end.
pub(super) fn paragraphs(
    lines: &[TextLineData],
    styles: Option<&Vec<NodeChange>>,
) -> Vec<Paragraph> {
    let styles = styles_by_id(styles);
    let mut paragraphs: Vec<Paragraph> = lines
        .iter()
        .map(|line| Paragraph::of(line, &styles))
        .collect();
    while paragraphs.last().is_some_and(Paragraph::is_plain) {
        paragraphs.pop();
    }
    paragraphs
}
