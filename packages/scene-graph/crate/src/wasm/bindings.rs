//! The values each layer's bindings give it.

use std::collections::BTreeMap;
use std::error::Error;

use open_pencil_fig::Document;
use open_pencil_fig::model::NodeChange;
use serde::Serialize;
use typed_index_collections::TiVec;

use super::pages::{Pages, pages};
use crate::bindings::{BoundValue, Field, LayerValues, Target, apply, bound_values};
use crate::variables::Variables;

#[derive(Default, Serialize)]
pub(super) struct BoundLayer {
    /// So a host can pair the layer with its own.
    name: Option<String>,
    /// By the scene graph's key for each binding.
    values: BTreeMap<String, BoundValue>,
    applied: AppliedSize,
}

/// The width and height a record holds once `apply` writes a layer's bound values into it, for
/// a layer that binds a size, so a host can check the record against its own layer.
#[derive(Default, Serialize)]
struct AppliedSize {
    #[serde(skip_serializing_if = "Option::is_none")]
    width: Option<f64>,
    #[serde(skip_serializing_if = "Option::is_none")]
    height: Option<f64>,
}

impl AppliedSize {
    fn of(record: &NodeChange, bound: &LayerValues) -> Self {
        let binds_size = bound
            .shown()
            .any(|(target, _)| matches!(target, Target::Field(Field::Width | Field::Height)));
        if !binds_size {
            return Self::default();
        }
        let mut record = record.clone();
        apply(&mut record, bound.shown());
        let size = record.size();
        Self {
            width: size.map(|size| size.x),
            height: size.map(|size| size.y),
        }
    }
}

/// Every layer of every page with the values its bindings give it.
pub(super) fn read(document: &Document) -> Result<Pages<Vec<BoundLayer>>, Box<dyn Error>> {
    let (variables, _) = Variables::read(document)?;
    let blobs = document.blobs()?;
    let read = pages(document, |properties| {
        let expansion = properties.expansion();
        let mut layers = TiVec::with_capacity(expansion.occurrences.len());
        for occurrence in expansion.occurrences.keys() {
            layers.push(BoundLayer {
                name: properties.of(occurrence)?.name().cloned(),
                ..BoundLayer::default()
            });
        }
        for bound in bound_values(properties, &variables, &blobs)? {
            let layer = &mut layers[bound.occurrence];
            layer.applied = AppliedSize::of(&*properties.of(bound.occurrence)?, &bound);
            layer.values = bound
                .shown()
                .map(|(target, value)| (target.key(), value.into_owned()))
                .collect();
        }
        Ok(layers.into())
    })?;
    Ok(read)
}
