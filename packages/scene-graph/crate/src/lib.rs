//! OpenPencil's scene graph semantics over `.fig` documents that `open-pencil-fig` reads. It
//! follows the TypeScript scene graph in `OpenPencil`'s `packages/scene-graph/src/`, which stays
//! the reference.
//!
//! So far it holds variables and their bindings: the collections and variables a document
//! defines, their values in each mode, resolving a variable through aliases, composed colors, and
//! formulas in the modes a layer is in, and the values a page's layers take from the variables
//! they bind.

pub mod bindings;
mod records;
pub mod variables;
#[cfg(all(target_arch = "wasm32", feature = "exports"))]
mod wasm;

pub use variables::Variables;

/// The README's examples, compiled as doc tests.
#[doc = include_str!("../README.md")]
#[cfg(doctest)]
pub struct ReadmeDoctests;
