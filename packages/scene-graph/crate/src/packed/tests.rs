use serde::Serialize;

use super::{Error, Packer, utf16_length};

#[derive(Serialize)]
struct Row {
    kind: &'static str,
    name: String,
    points: Vec<[f64; 2]>,
}

fn row(name: &str, x: f64) -> Row {
    Row {
        kind: "FRAME",
        name: name.to_owned(),
        points: vec![[x, 0.5]],
    }
}

#[test]
fn a_piece_holds_only_what_no_earlier_one_does() {
    let mut packer = Packer::new();
    packer.row(&row("first", 1.5)).unwrap();
    let first = packer.take().unwrap();
    packer.row(&row("first", 1.5)).unwrap();
    let same = packer.take().unwrap();
    // The header, then the row: its template and that nothing differs from it.
    assert_eq!(same.len(), 8 * 4 + 2 * 4);
    assert!(first.len() > same.len());
    packer.row(&row("second", 1.5)).unwrap();
    let named = packer.take().unwrap();
    // One string and its length, and the field that differs.
    assert_eq!(named.len(), same.len() + "second".len() + 4 + 2 * 4);
}

#[test]
fn a_row_is_an_object() {
    let mut packer = Packer::new();
    assert!(matches!(packer.row(&[1, 2]), Err(Error::NotAnObject)));
    assert!(matches!(packer.row(&"text"), Err(Error::NotAnObject)));
    packer.row(&row("after", 1.0)).unwrap();
}

#[test]
fn text_is_measured_as_a_host_holds_it() {
    for text in ["", "plain", "café", "漢字", "👩‍🎨 𝒳"] {
        let units = u32::try_from(text.encode_utf16().count()).unwrap();
        assert_eq!(utf16_length(text.as_bytes()), units, "{text}");
    }
}
