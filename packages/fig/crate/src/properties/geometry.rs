//! Sizes and positions replayed for a whole page: an instance placed at another size than its
//! component moves and resizes its layers by their own constraints and sizes
//! (`packages/fig/src/instance-overrides/resize.ts`), and a uniform scale multiplies them
//! (`scale/layout.ts`).

mod placement;

use core::ops::Range;
use std::collections::hash_map::Entry;
use std::collections::{BTreeMap, HashMap};

use typed_index_collections::{TiSlice, TiVec};

use super::{Properties, Replay, keeps, maps};
use crate::constraints::{Axis, constrained, keep_locked_ratio};
use crate::expand::{FieldFilter, Layer, OccurrenceId, Source, Step};
use crate::index::RecordId;
use crate::model::{Matrix, NodeField, NodeType, VariableDataMapEntry, VariableField};
use placement::{Placed, Placement};

/// A layer's size and position, from its `size` and `transform`.
#[derive(Debug, Clone, Copy, Default, PartialEq)]
pub struct Geometry {
    pub size: Option<[f64; 2]>,
    /// `m00, m01, m02, m10, m11, m12`.
    pub transform: Option<[f64; 6]>,
    pub outline_scale: OutlineScale,
}

/// How much larger than its component, along x and y, a vector draws the outlines it inherits:
/// they are saved at the component's size, and follow each scale and resize of the instances the
/// vector is in. Outlines Figma saved for the placed layer replace them, already at its size
/// (`packages/fig/src/instance-overrides/scale/outline.ts`).
#[derive(Debug, Clone, Copy, PartialEq)]
pub struct OutlineScale {
    pub fill: [f64; 2],
    pub stroke: [f64; 2],
}

impl Default for OutlineScale {
    fn default() -> Self {
        Self {
            fill: [1.0; 2],
            stroke: [1.0; 2],
        }
    }
}

impl OutlineScale {
    fn grow(&mut self, by: [f64; 2]) {
        for scale in [&mut self.fill, &mut self.stroke] {
            scale[0] *= by[0];
            scale[1] *= by[1];
        }
    }
}

fn placed_transform(transform: [f64; 6], x: Axis, y: Axis) -> [f64; 6] {
    let [m00, m01, _, m10, m11, _] = transform;
    let mut placed = transform;
    placed[2] = x.position;
    placed[5] = y.position;
    if x.flipped {
        placed[0] = -m00;
        placed[3] = -m10;
        placed[2] += x.size * m00;
        placed[5] += x.size * m10;
    }
    if y.flipped {
        placed[1] = -m01;
        placed[4] = -m11;
        placed[2] += y.size * m01;
        placed[5] += y.size * m11;
    }
    placed
}

const IDENTITY: [f64; 6] = [1.0, 0.0, 0.0, 0.0, 1.0, 0.0];

type BoundReplacementSize = [Option<f64>; 2];

/// The swapped record a replacement's bound size belongs to, so that only its own layers and
/// resize take it, not those of an instance expanding it.
type SwappedSize = Option<(RecordId, BoundReplacementSize)>;

/// A swapped instance waiting for its `Step::Fit` (`SwappedFit`).
#[derive(Debug, Clone, Copy)]
struct Fitted {
    /// The replacement's size, at the instance's scale.
    replacement: [f64; 2],
    /// The size it had once laid out, at its owners' scale: one an owner's layer changed.
    laid_out: [f64; 2],
    /// The size its own layers are placed for.
    children_at: [f64; 2],
}

/// The swapped instances waiting for their fit, by occurrence: an owner's subtree is a range.
type Waiting = BTreeMap<OccurrenceId, Fitted>;

fn replacement_size_for(swapped: SwappedSize, record: RecordId) -> BoundReplacementSize {
    swapped
        .filter(|(owner, _)| *owner == record)
        .map_or([None; 2], |(_, size)| size)
}

fn sized(replacement: BoundReplacementSize, scale: f64, size: [f64; 2]) -> [f64; 2] {
    [0, 1].map(|axis| replacement[axis].map_or(size[axis], |own| own * scale))
}

fn scaled(size: [f64; 2], factor: f64) -> [f64; 2] {
    size.map(|side| side * factor)
}

fn matrix(m: &Matrix) -> [f64; 6] {
    [m.m00, m.m01, m.m02, m.m10, m.m11, m.m12]
}

/// The replay of an expansion's steps, as far as it has come.
struct GeometryReplay<'r> {
    properties: &'r Properties<'r>,
    geometry: TiVec<OccurrenceId, Geometry>,
    placement: TiVec<OccurrenceId, Placement>,
    /// The size each occurrence had before its latest record layer: its component's size.
    before: TiVec<OccurrenceId, Option<[f64; 2]>>,
    replacement_sizes: TiVec<OccurrenceId, SwappedSize>,
    /// Each entry's placement, read once: a component's records place every instance of it.
    read: HashMap<Source, Placed>,
    waiting: Waiting,
}

impl<'r> GeometryReplay<'r> {
    fn new(properties: &'r Properties<'r>) -> Self {
        let count = properties.expansion.occurrences.len();
        Self {
            properties,
            geometry: vec![Geometry::default(); count].into(),
            placement: vec![Placement::default(); count].into(),
            before: vec![None; count].into(),
            replacement_sizes: vec![None; count].into(),
            read: HashMap::new(),
            waiting: Waiting::new(),
        }
    }

    /// An occurrence and everything below it.
    fn subtree(&self, root: OccurrenceId) -> Range<OccurrenceId> {
        root..self.properties.expansion.occurrences[root].end
    }

    /// Applies the layer that is the expansion's `step`th step.
    fn layer(&mut self, step: usize, layer: &Layer) -> crate::Result<()> {
        if matches!(layer.source, Source::DefaultName(_)) {
            return Ok(());
        }
        let Some(span) = self.properties.span(layer.source)? else {
            return Ok(());
        };
        let at = layer.target;
        let (replacement_size, scale) = match layer.source {
            Source::Record(record) => self.record_size(step, layer, record)?,
            _ => ([None; 2], 1.0),
        };
        let entry = match self.read.entry(layer.source) {
            Entry::Occupied(found) => found.into_mut(),
            Entry::Vacant(slot) => slot.insert(self.properties.decode(span)?),
        }
        .clone();
        let unedited = self.properties.swapped_unedited(layer)?;
        let kept = |field| keeps(layer, field) && !unedited.contains(&field);
        let shape = &mut self.geometry[at];
        if let Some(size) = entry.size.as_ref().filter(|_| kept(NodeField::Size)) {
            shape.size = Some(sized(replacement_size, scale, [size.x, size.y]));
        }
        if let Some(transform) = &entry.transform
            && kept(NodeField::Transform)
        {
            shape.transform = Some(matrix(transform));
        }
        if matches!(layer.source, Source::Derived(_)) {
            if entry.fill_geometry.is_some() {
                shape.outline_scale.fill = [1.0; 2];
            }
            if entry.stroke_geometry.is_some() {
                shape.outline_scale.stroke = [1.0; 2];
            }
        }
        self.placement[at].take(entry, kept);
        Ok(())
    }

    /// The sides a record's layer takes from its replacement, and the scale they are placed at.
    fn record_size(
        &mut self,
        step: usize,
        layer: &Layer,
        record: RecordId,
    ) -> crate::Result<(BoundReplacementSize, f64)> {
        let (at, only) = (layer.target, layer.only);
        let size = self.geometry[at].size;
        if !only.intersects(FieldFilter::PLACED) {
            self.before[at] = size;
        }
        // The scaled record layer reuses the size captured before scaling.
        if only.contains(FieldFilter::REPLACED_COPIES) && !only.contains(FieldFilter::SCALED) {
            let bound = self
                .properties
                .bound_replacement_size(at, step, record, size)?;
            self.replacement_sizes[at] = Some((record, bound));
        }
        let scale = if only.intersects(FieldFilter::SCALED | FieldFilter::SIZE) {
            self.record_scale(record)
        } else {
            1.0
        };
        Ok((
            replacement_size_for(self.replacement_sizes[at], record),
            scale,
        ))
    }

    fn record_scale(&self, record: RecordId) -> f64 {
        f64::from(self.properties.index.records[record].scale)
    }

    /// Applies the scale that is the expansion's `step`th step.
    fn scale(&mut self, step: usize, owner: OccurrenceId, factor: f64) {
        let expansion = self.properties.expansion;
        let applies = |layer| expansion.scales(step, layer);
        let range = self.subtree(owner);
        let layers = (owner.0..).map(OccurrenceId);
        let shapes = self.geometry[range.clone()].iter_mut();
        let placed = shapes.zip(&self.placement[range.clone()]);
        for (layer, (shape, place)) in layers.zip(placed) {
            if !applies(layer) {
                continue;
            }
            if place.node_type == Some(NodeType::Vector) {
                shape.outline_scale.grow([factor; 2]);
            }
            if let Some(size) = &mut shape.size {
                *size = scaled(*size, factor);
            }
            if let Some(transform) = &mut shape.transform {
                transform[2] *= factor;
                transform[5] *= factor;
            }
        }
        // A scale changes what a waiting fit compares, as it does the layers.
        let waiting = self.waiting.range_mut(range);
        for (_, fit) in waiting.filter(|(at, _)| applies(**at)) {
            *fit = Fitted {
                replacement: scaled(fit.replacement, factor),
                laid_out: scaled(fit.laid_out, factor),
                children_at: scaled(fit.children_at, factor),
            };
        }
    }

    fn resize(
        &mut self,
        owner: OccurrenceId,
        record: RecordId,
        swapped: bool,
    ) -> crate::Result<()> {
        let Some(base) = self.before[owner] else {
            return Ok(());
        };
        let span = self.properties.index.records[record].span;
        let entry: Placed = self.properties.decode(span)?;
        let scale = self.record_scale(record);
        let base = scaled(base, scale);
        let laid_out = match entry.size {
            Some(after) => {
                let replacement = replacement_size_for(self.replacement_sizes[owner], record);
                let after = sized(replacement, scale, [after.x, after.y]);
                self.place_layers(owner, base, after);
                after
            }
            // A record that keeps no size stays as its replacement placed it.
            None => self.geometry[owner].size.unwrap_or(base),
        };
        if swapped {
            self.waiting.insert(
                owner,
                Fitted {
                    replacement: base,
                    laid_out,
                    children_at: laid_out,
                },
            );
        }
        Ok(())
    }

    fn fit(&mut self, swapped: OccurrenceId, record: RecordId) -> crate::Result<()> {
        let Some(Fitted {
            replacement,
            laid_out,
            children_at,
        }) = self.waiting.remove(&swapped)
        else {
            return Ok(());
        };
        let current = self.geometry[swapped].size.unwrap_or(laid_out);
        let parent = self.properties.expansion.occurrences[swapped].parent.some();
        let direction = parent.and_then(|parent| self.placement[parent].stack_mode.as_ref());
        let place = &self.placement[swapped];
        let hugged = place.hugged_axes();
        let filled = place.filled_axes(direction);
        let own = self.properties.own_size_bindings(record)?;
        let size = [0, 1].map(|axis| {
            let takes =
                hugged[axis] && !filled[axis] && !own[axis] && current[axis] == laid_out[axis];
            if takes {
                replacement[axis]
            } else {
                current[axis]
            }
        });
        self.place_layers(swapped, children_at, size);
        self.geometry[swapped].size = Some(size);
        Ok(())
    }

    /// Places the layers in one that goes from `before` to `after` by their constraints, and
    /// follows it for the instances below that wait for their fit (`followResize`): one it
    /// resizes has its own layers resized with it, while the size an owner left it is what the
    /// fit compares.
    fn place_layers(&mut self, root: OccurrenceId, before: [f64; 2], after: [f64; 2]) {
        let waiting = self.waiting.range(self.subtree(root));
        let sizes: Vec<(OccurrenceId, Option<[f64; 2]>)> = waiting
            .map(|(&at, _)| (at, self.geometry[at].size))
            .collect();
        self.properties
            .resize(&mut self.geometry, &self.placement, root, before, after);
        for (at, from) in sizes {
            let (Some(from), Some(to)) = (from, self.geometry[at].size) else {
                continue;
            };
            if from == to {
                continue;
            }
            if let Some(fit) = self.waiting.get_mut(&at) {
                fit.children_at = [0, 1].map(|axis| {
                    if from[axis] > 0.0 {
                        fit.children_at[axis] * to[axis] / from[axis]
                    } else {
                        fit.children_at[axis]
                    }
                });
            }
        }
    }
}

impl Properties<'_> {
    /// Sizes and positions after every step, for every occurrence.
    pub(super) fn replay_geometry(&self) -> crate::Result<TiVec<OccurrenceId, Geometry>> {
        let mut replay = GeometryReplay::new(self);
        for (at, step) in self.expansion.steps.iter().enumerate() {
            match *step {
                Step::Layer(ref layer) => replay.layer(at, layer)?,
                Step::Scale { owner, factor } => replay.scale(at, owner, factor),
                Step::Resize {
                    owner,
                    record,
                    swapped,
                } => replay.resize(owner, record, swapped)?,
                Step::Fit { swapped, record } => replay.fit(swapped, record)?,
            }
        }
        Ok(replay.geometry)
    }

    /// The size a swapped record's replacement binds, from the layers its expansion applied
    /// to the occurrence before the record's own, on each axis the record leaves to it.
    fn bound_replacement_size(
        &self,
        at: OccurrenceId,
        before_step: usize,
        swapped: RecordId,
        size: Option<[f64; 2]>,
    ) -> crate::Result<BoundReplacementSize> {
        let Some(size) = size else {
            return Ok([None; 2]);
        };
        let mut replacement = Replay::new();
        let layers = self.layers_of(at).iter();
        for &step in layers.take_while(|&&step| (step as usize) < before_step) {
            if let Step::Layer(layer) = self.expansion.steps[step as usize] {
                replacement.layer(self, layer)?;
            }
        }
        let own = self.own_consumption(swapped)?;
        let bindings = maps::consumption(&replacement.props);
        let names = |entry: &VariableDataMapEntry, field: &VariableField| {
            maps::field_of(entry) == Some(field)
        };
        let binds = |field: VariableField| {
            bindings
                .iter()
                .any(|entry| names(entry, &field) && maps::references_variable(entry))
                && !own.iter().any(|entry| names(entry, &field))
        };
        Ok([
            binds(VariableField::Width).then_some(size[0]),
            binds(VariableField::Height).then_some(size[1]),
        ])
    }

    /// The variable bindings a swapped record holds beside those it copies from the component it
    /// replaced.
    fn own_consumption(&self, swapped: RecordId) -> crate::Result<Vec<VariableDataMapEntry>> {
        let Some(record) = self.prepared(swapped)? else {
            return Ok(Vec::new());
        };
        let replaced = self
            .index
            .find(self.index.records[swapped].component)
            .map(|replaced| self.prepared(replaced))
            .transpose()?
            .flatten();
        Ok(maps::own_consumption(&record, replaced.as_deref()))
    }

    /// Whether a swapped record binds its width and its height to variables of its own.
    fn own_size_bindings(&self, swapped: RecordId) -> crate::Result<[bool; 2]> {
        let own = self.own_consumption(swapped)?;
        let binds = |field: VariableField| {
            own.iter()
                .any(|entry| maps::field_of(entry) == Some(&field))
        };
        Ok([binds(VariableField::Width), binds(VariableField::Height)])
    }

    /// Freeform resize: an instance's layers follow their constraints, each layer's own layers
    /// following it in turn (`resizeFreeformOccurrence`).
    fn resize(
        &self,
        geometry: &mut TiSlice<OccurrenceId, Geometry>,
        placement: &TiSlice<OccurrenceId, Placement>,
        root: OccurrenceId,
        before: [f64; 2],
        after: [f64; 2],
    ) {
        if before == after {
            return;
        }
        let auto_layout = placement[root].has_auto_layout();
        let children: Vec<OccurrenceId> = self.expansion.children_of(root).collect();
        for at in children {
            if auto_layout && !placement[at].is_absolute() {
                continue;
            }
            let Some(size) = geometry[at].size else {
                continue;
            };
            let transform = geometry[at].transform.unwrap_or(IDENTITY);
            let place = &placement[at];
            let (horizontal, vertical) = (place.horizontal.as_ref(), place.vertical.as_ref());
            let (x, y) = keep_locked_ratio(
                constrained(
                    Axis::at(transform[2], size[0]),
                    before[0],
                    after[0],
                    horizontal,
                ),
                constrained(
                    Axis::at(transform[5], size[1]),
                    before[1],
                    after[1],
                    vertical,
                ),
                horizontal,
                vertical,
                place.aspect_ratio(),
            );
            let resized = [x.size, y.size];
            self.resize(geometry, placement, at, size, resized);
            if place.node_type == Some(NodeType::Vector) && size[0] > 0.0 && size[1] > 0.0 {
                let grown = [0, 1].map(|axis| resized[axis] / size[axis]);
                geometry[at].outline_scale.grow(grown);
            }
            geometry[at].size = Some(resized);
            geometry[at].transform = Some(placed_transform(transform, x, y));
        }
    }
}
