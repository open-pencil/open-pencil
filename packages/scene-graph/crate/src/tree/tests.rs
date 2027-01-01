use open_pencil_fig::Document;

use super::Tree;

const FILE: &[u8] = include_bytes!(concat!(
    env!("WORKSPACE_DIR"),
    "/tests/fixtures/circle-text.fig"
));

#[test]
fn loading_a_page_again_changes_nothing() {
    let document = Document::open(FILE).unwrap();
    let records = document.records();
    let tree = Tree::open(&records).unwrap().load_page(0).unwrap();
    let (layers, parts) = (tree.layers().len(), tree.parts.len());
    let tree = tree.load_page(0).unwrap();
    assert_eq!((tree.layers().len(), tree.parts.len()), (layers, parts));
}

#[test]
fn gives_the_records_of_loaded_pages_alone() {
    let document = Document::open(FILE).unwrap();
    let records = document.records();
    let page = document.index.pages[0];
    let tree = Tree::open(&records).unwrap();
    assert!(tree.records().unwrap().page(page).is_none());
    let tree = tree.load_page(0).unwrap();
    let layers = tree.records().unwrap();
    let expansion = layers.page(page).unwrap().expansion();
    assert_eq!(expansion.occurrences.raw[0].record, page);
}
