//! The trees of layers a document opens as, each layer in the TypeScript scene graph's shape.

use std::error::Error;

use open_pencil_fig::Records;
use serde::{Serialize, Serializer};

use super::pages::{Page, page_id};
use super::pieces::Pieces;
use crate::tree::{Details, Tree};
use crate::variables::Variables;

#[derive(Serialize)]
pub(super) struct Trees<'d> {
    /// The layers a document holds with each page opened on its own.
    pages: Vec<Page<Layers<'d>>>,
    /// Those it holds with every page opened in turn.
    all: Layers<'d>,
}

pub(super) fn read<'d>(records: &'d Records<'d>) -> Result<Trees<'d>, Box<dyn Error>> {
    let document = records.document();
    let (variables, _) = Variables::read(document)?;
    let mut pages = Vec::new();
    let mut all = Tree::open(records)?;
    for page in 0..document.index.pages.len() {
        all = all.load_page(page)?;
        pages.push(Page {
            id: page_id(document, page),
            layers: Layers::of(Tree::open(records)?.load_page(page)?, &variables)?,
        });
    }
    Ok(Trees {
        pages,
        all: Layers::of(all, &variables)?,
    })
}

/// A tree and what it says about each layer, written as a list of rows.
struct Layers<'d> {
    tree: Tree<'d>,
    details: Details,
}

impl<'d> Layers<'d> {
    fn of(tree: Tree<'d>, variables: &Variables) -> open_pencil_fig::Result<Self> {
        let details = tree.records()?.details(variables)?;
        Ok(Self { tree, details })
    }
}

impl Serialize for Layers<'_> {
    fn serialize<S: Serializer>(&self, serializer: S) -> Result<S::Ok, S::Error> {
        serializer.collect_seq(self.details.rows(&self.tree))
    }
}

/// The rows of each page's tree, then those of every page's, packed.
pub(super) fn pack<'d>(records: &'d Records<'d>) -> Result<Vec<u8>, Box<dyn Error>> {
    let trees = read(records)?;
    let mut pieces = Pieces::default();
    let pages = trees.pages.iter().map(|page| &page.layers);
    for layers in pages.chain([&trees.all]) {
        pieces.add(layers.details.rows(&layers.tree))?;
    }
    Ok(pieces.bytes)
}
