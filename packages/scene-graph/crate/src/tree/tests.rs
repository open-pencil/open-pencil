use open_pencil_fig::Document;

use super::Tree;

const FILE: &[u8] = include_bytes!(concat!(
    env!("WORKSPACE_DIR"),
    "/tests/fixtures/circle-text.fig"
));

#[test]
fn loading_a_page_again_changes_nothing() {
    let document = Document::open(FILE).unwrap();
    let tree = Tree::open(&document).unwrap().load_page(0).unwrap();
    let (layers, parts) = (tree.layers().len(), tree.parts.len());
    let tree = tree.load_page(0).unwrap();
    assert_eq!((tree.layers().len(), tree.parts.len()), (layers, parts));
}
