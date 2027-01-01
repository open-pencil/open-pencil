//! The trees of layers a document opens as, each layer in the TypeScript scene graph's shape.

use std::collections::{BTreeMap, HashMap};
use std::error::Error;

use open_pencil_fig::Document;
use open_pencil_fig::index::guid_string;
use open_pencil_fig::model::{ComponentPropAssignment, GUID, Matrix, NodeChange, Vector};
use serde::{Serialize, Serializer};
use typed_index_collections::TiVec;

use super::pages::{Page, page_id};
use crate::tree::{
    Fields, LayerId, Links, OverriddenField, Overrides, PropertyCopy, SourceMetadata, Tree,
};
use crate::variables::{Id, Variables};

#[derive(Serialize)]
pub(super) struct Trees<'d> {
    /// The layers a document holds with each page opened on its own.
    pages: Vec<Page<Layers<'d>>>,
    /// Those it holds with every page opened in turn.
    all: Layers<'d>,
}

pub(super) fn read(document: &Document) -> Result<Trees<'_>, Box<dyn Error>> {
    let (variables, _) = Variables::read(document)?;
    let mut pages = Vec::new();
    let mut all = Tree::open(document)?;
    for page in 0..document.index.pages.len() {
        all = all.load_page(page)?;
        pages.push(Page {
            id: page_id(document, page),
            layers: Layers::of(Tree::open(document)?.load_page(page)?, &variables)?,
        });
    }
    Ok(Trees {
        pages,
        all: Layers::of(all, &variables)?,
    })
}

/// A tree and what it says about each layer, written as a list of [`TreeLayer`].
struct Layers<'d> {
    tree: Tree<'d>,
    links: TiVec<LayerId, Links>,
    overrides: HashMap<LayerId, Overrides>,
    sources: TiVec<LayerId, SourceMetadata>,
}

impl<'d> Layers<'d> {
    fn of(tree: Tree<'d>, variables: &Variables) -> open_pencil_fig::Result<Self> {
        let links = tree.links()?;
        let overrides = tree.overrides(&links)?;
        let sources = tree.sources(&links, &overrides, variables)?;
        Ok(Self {
            tree,
            links,
            overrides,
            sources,
        })
    }
}

impl Serialize for Layers<'_> {
    fn serialize<S: Serializer>(&self, serializer: S) -> Result<S::Ok, S::Error> {
        let id = |layer| self.tree[layer].id.as_str();
        let layers = self.tree.ids().zip(self.tree.layers());
        let said = self.links.iter().zip(&self.sources);
        serializer.collect_seq(layers.zip(said).map(|((at, layer), (links, source))| {
            let overrides = self.overrides.get(&at);
            TreeLayer {
                id: &layer.id,
                parent_id: layer.parent.map(id),
                child_ids: layer.children.iter().copied().map(id).collect(),
                component_id: layer.component.map(id),
                links,
                overrides: overrides.map(overridden).unwrap_or_default(),
                source: Source::of(&layer.id, source),
            }
        }))
    }
}

/// A layer as a host compares it with its own: its place in the tree, by ids, its links, what it
/// changes from its component, and what it keeps of its record.
#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
struct TreeLayer<'l> {
    id: &'l str,
    parent_id: Option<&'l str>,
    child_ids: Vec<&'l str>,
    component_id: Option<&'l str>,
    #[serde(flatten)]
    links: &'l Links,
    overrides: BTreeMap<&'l str, Vec<String>>,
    source: Source<'l>,
}

/// The fields an instance overrides, by the path of the layer they are on, its own under an empty
/// one.
fn overridden(overrides: &Overrides) -> BTreeMap<&str, Vec<String>> {
    let layers = overrides.layers.iter();
    let layers = layers.map(|(path, fields)| (path.as_str(), fields));
    std::iter::once(("", &overrides.own))
        .chain(layers)
        .filter(|(_, fields)| !fields.fields.is_empty())
        .map(|(path, fields)| (path, names(fields)))
        .collect()
}

/// The names of overridden fields, sorted; a swap to a component the file lacks names it after
/// its field.
fn names(fields: &Fields) -> Vec<String> {
    let names = fields.fields.iter().map(|field| {
        let missing = fields.missing_component.as_ref();
        match missing.filter(|_| *field == OverriddenField::COMPONENT) {
            Some(missing) => format!("{field} {missing}"),
            None => field.to_string(),
        }
    });
    let mut names: Vec<String> = names.collect();
    names.sort_unstable();
    names
}

/// `SourceMetadata` in `packages/scene-graph/src/types.ts`, with each blob as its index in the
/// file, and without the fields edited since the file was read, of which there are none.
#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
struct Source<'l> {
    format: Option<&'static str>,
    id: Option<Id>,
    order_key: Option<&'l str>,
    fig: FigSource<'l>,
}

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
struct FigSource<'l> {
    raw_size: Option<&'l Vector>,
    raw_transform: Option<&'l Matrix>,
    raw_node_fields: RawNodeFields<'l>,
    layout: &'l NodeChange,
    symbol_overrides: &'l [NodeChange],
    component_prop_assignments: &'l [ComponentPropAssignment],
    hidden_slot_assignments: &'l [ComponentPropAssignment],
    derived_symbol_data: &'l [NodeChange],
    derived_symbol_data_layout_version: Option<i32>,
    uniform_scale_factor: Option<f64>,
}

#[derive(Serialize)]
struct RawNodeFields<'l> {
    #[serde(flatten)]
    saved: NodeChange,
    #[serde(rename = "componentPropDefs", skip_serializing_if = "Vec::is_empty")]
    copies: Vec<KeptCopy<'l>>,
}

/// A variant's copy of a property as the reader keeps it (`keepCopyGuids` in
/// `packages/fig/src/document/component/links.ts`).
#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
struct KeptCopy<'l> {
    id: &'l GUID,
    parent_prop_def_id: &'l GUID,
    kept_by: &'l str,
}

impl<'l> Source<'l> {
    fn of(layer: &'l str, source: &'l SourceMetadata) -> Self {
        let record = source.record.as_deref();
        let symbol = record.and_then(NodeChange::symbol_data);
        let guid = record.and_then(NodeChange::guid);
        let kept = |PropertyCopy { id, property }: &'l PropertyCopy| KeptCopy {
            id,
            parent_prop_def_id: property,
            kept_by: layer,
        };
        Self {
            format: record.map(|_| "fig"),
            id: guid.map(|guid| guid_string(guid.packed())),
            order_key: source.order_key.as_deref(),
            fig: FigSource {
                raw_size: record.and_then(NodeChange::size),
                raw_transform: record.and_then(NodeChange::transform),
                raw_node_fields: RawNodeFields {
                    saved: source.raw_fields(),
                    copies: source.property_copies.iter().map(kept).collect(),
                },
                layout: &source.layout,
                symbol_overrides: symbol
                    .and_then(|symbol| symbol.symbol_overrides.as_deref())
                    .unwrap_or_default(),
                component_prop_assignments: record
                    .and_then(NodeChange::component_prop_assignments)
                    .map_or(&[], Vec::as_slice),
                hidden_slot_assignments: &source.hidden_slot_assignments,
                derived_symbol_data: record
                    .and_then(NodeChange::derived_symbol_data)
                    .map_or(&[], Vec::as_slice),
                derived_symbol_data_layout_version: record
                    .and_then(NodeChange::derived_symbol_data_layout_version),
                uniform_scale_factor: source.uniform_scale_factor,
            },
        }
    }
}
