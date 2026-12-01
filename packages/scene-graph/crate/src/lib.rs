//! OpenPencil's scene graph semantics over `.fig` documents that `open-pencil-fig` reads. It
//! follows the TypeScript scene graph in `OpenPencil`'s `packages/scene-graph/src/`, which stays
//! the reference.
//!
//! So far it holds variables: the collections and variables a document defines, their values in
//! each mode, and resolving a variable through aliases, composed colors, and formulas in the
//! modes a layer is in.

pub mod bindings;
mod records;
pub mod variables;
#[cfg(all(target_arch = "wasm32", feature = "exports"))]
mod wasm;

pub use variables::Variables;
