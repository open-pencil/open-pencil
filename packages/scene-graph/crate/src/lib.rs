//! OpenPencil's scene graph semantics over `.fig` documents that `open-pencil-fig` reads. It
//! follows the TypeScript scene graph in `OpenPencil`'s `packages/scene-graph/src/`, which stays
//! the reference.
//!
//! So far it holds variables and their bindings: the collections and variables a document
//! defines, their values in each mode, resolving a variable through aliases, composed colors, and
//! formulas in the modes a layer is in, the values a page's layers take from the variables they
//! bind, the fields of the layer each record makes, and the tree of layers a document's pages
//! hold, each with its id, the component it shows, and the fields it changes from it.

pub mod bindings;
pub mod convert;
pub mod packed;
mod records;
mod resize;
pub mod tree;
pub mod variables;
#[cfg(all(target_arch = "wasm32", feature = "exports"))]
mod wasm;

pub use variables::Variables;

/// The README's examples, compiled as doc tests.
#[doc = include_str!("../README.md")]
#[cfg(doctest)]
pub struct ReadmeDoctests;
