//! What a document's layers take from the variables they bind, following the reader's document
//! binding passes (`packages/fig/src/document/bindings/`) over the fig crate's expanded pages:
//! which field or paint each record binds to which variable, and the value each takes in the
//! modes its layer is in.

mod apply;
mod context;
mod fields;
mod layers;
mod locked_ratio;
mod passes;
mod read;
mod scales;

pub use apply::apply;
pub use fields::{EffectProperty, Field, PaintList, Target};
pub(crate) use passes::same_size;
pub use passes::{BoundSize, BoundValue, Kept, LayerValues, bound_values};
pub use read::{Binding, bindings};
pub(crate) use read::{
    binds_weight, claimed_targets, consumption_entries, entry_binding, is_unit, named_variable,
    names_variable,
};
pub use scales::{OPACITY_UNIT, Scales};
