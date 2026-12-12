//! Sizes and positions replayed for a whole page: an instance placed at another size than its
//! component moves and resizes its layers by their own constraints and sizes
//! (`packages/fig/src/instance-overrides/resize.ts`), and a uniform scale multiplies them
//! (`scale/layout.ts`).

use std::collections::HashMap;
use std::collections::hash_map::Entry;

use serde::Deserialize;
use typed_index_collections::{TiSlice, TiVec};

use super::{Properties, Replay, keeps, maps};
use crate::expand::{FieldFilter, OccurrenceId, Source, Step};
use crate::index::{NO_GUID, RecordId};
use crate::model::{
    ConstraintType, Matrix, NodeChange, NodeField, NodeType, OptionalVector, StackCounterAlign,
    StackMode, StackPositioning, StackSize, TextAutoResize, VariableDataMapEntry, VariableField,
    Vector,
};

/// A layer's size and position, from its `size` and `transform`.
#[derive(Debug, Clone, Copy, Default, PartialEq)]
pub struct Geometry {
    pub size: Option<[f64; 2]>,
    /// `m00, m01, m02, m10, m11, m12`.
    pub transform: Option<[f64; 6]>,
}

/// The fields of an entry the replay reads; the rest are skipped in the bytes.
#[derive(Deserialize, Default, Clone)]
#[serde(default)]
struct Placed {
    size: Option<Vector>,
    transform: Option<Matrix>,
    #[serde(rename = "stackMode")]
    stack_mode: Option<StackMode>,
    #[serde(rename = "stackPositioning")]
    stack_positioning: Option<StackPositioning>,
    #[serde(rename = "horizontalConstraint")]
    horizontal: Option<ConstraintType>,
    #[serde(rename = "verticalConstraint")]
    vertical: Option<ConstraintType>,
    r#type: Option<NodeType>,
    #[serde(rename = "targetAspectRatio")]
    target_aspect_ratio: Option<OptionalVector>,
    #[serde(rename = "textAutoResize")]
    text_auto_resize: Option<TextAutoResize>,
    #[serde(rename = "resizeToFit")]
    resize_to_fit: Option<bool>,
}

/// What a resize reads of a layer besides its geometry.
#[derive(Clone, Default)]
struct Placement {
    auto_layout: bool,
    absolute: bool,
    horizontal: Option<ConstraintType>,
    vertical: Option<ConstraintType>,
    node_type: Option<NodeType>,
    target_aspect_ratio: Option<Vector>,
    text_auto_resize: Option<TextAutoResize>,
    resize_to_fit: bool,
}

impl Placement {
    fn aspect_ratio(&self) -> Option<f64> {
        let target = self.target_aspect_ratio.as_ref()?;
        let positive =
            target.x.is_finite() && target.y.is_finite() && target.x > 0.0 && target.y > 0.0;
        let sized_by_content = !matches!(self.text_auto_resize, None | Some(TextAutoResize::None));
        let holds = match self.node_type {
            Some(NodeType::Document | NodeType::Variable | NodeType::Group) => false,
            Some(NodeType::Frame) => !self.is_frame_stored_group(),
            Some(NodeType::Text | NodeType::TextPath) => !sized_by_content,
            _ => true,
        };
        (positive && holds).then(|| target.x / target.y)
    }

    fn is_frame_stored_group(&self) -> bool {
        self.resize_to_fit && !self.auto_layout
    }
}

#[derive(Clone, Copy)]
struct Axis {
    position: f64,
    size: f64,
    flipped: bool,
}

impl Axis {
    fn at(position: f64, size: f64) -> Self {
        Self {
            position,
            size,
            flipped: false,
        }
    }
}

/// `Math.round`, which takes a half up where `f64::round` takes it away from zero.
fn round_half_up(value: f64) -> f64 {
    let rounded = value.round();
    if value - rounded == 0.5 {
        rounded + 1.0
    } else {
        rounded
    }
}

/// A layer's position and size along one axis once its parent goes from `before` to `after`.
fn constrained(
    constraint: Option<&ConstraintType>,
    position: f64,
    size: f64,
    before: f64,
    after: f64,
) -> Axis {
    let delta = round_half_up(after) - round_half_up(before);
    match constraint {
        Some(ConstraintType::Max) => Axis::at(position + delta, size),
        Some(ConstraintType::Center) => Axis::at(
            position + round_half_up(after / 2.0) - round_half_up(before / 2.0),
            size,
        ),
        Some(ConstraintType::Stretch) => stretched(position, size, size + delta),
        Some(ConstraintType::Scale) if before > 0.0 => {
            let factor = after / before;
            Axis::at(position * factor, size * factor)
        }
        _ => Axis::at(position, size),
    }
}

fn stretched(position: f64, size: f64, stretched: f64) -> Axis {
    if stretched == 0.0 {
        return Axis::at(position, size);
    }
    if stretched > 0.0 {
        return Axis::at(position, stretched);
    }
    Axis {
        position: position + stretched,
        size: -stretched,
        flipped: true,
    }
}

fn follows_parent(constraint: Option<&ConstraintType>) -> bool {
    matches!(
        constraint,
        Some(ConstraintType::Stretch | ConstraintType::Scale)
    )
}

fn resized_in_place(placed: Axis, size: f64, constraint: Option<&ConstraintType>) -> Axis {
    match constraint {
        Some(ConstraintType::Max) => Axis::at(placed.position + placed.size - size, size),
        Some(ConstraintType::Center) => {
            Axis::at(placed.position + (placed.size - size) / 2.0, size)
        }
        _ => Axis::at(placed.position, size),
    }
}

fn keep_locked_ratio(x: Axis, y: Axis, place: &Placement) -> (Axis, Axis) {
    let (horizontal, vertical) = (place.horizontal.as_ref(), place.vertical.as_ref());
    let Some(ratio) = place.aspect_ratio() else {
        return (x, y);
    };
    let flexible_x = follows_parent(horizontal);
    if flexible_x == follows_parent(vertical) {
        return (x, y);
    }
    if flexible_x {
        (x, resized_in_place(y, x.size / ratio, vertical))
    } else {
        (resized_in_place(x, y.size * ratio, horizontal), y)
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

type ReplacementSize = [Option<f64>; 2];

/// The swapped record a replacement's size belongs to, so that only its own layers and resize
/// take it, not those of an instance expanding it.
type SwappedSize = Option<(RecordId, ReplacementSize)>;

fn replacement_size_for(swapped: SwappedSize, record: RecordId) -> ReplacementSize {
    swapped
        .filter(|(owner, _)| *owner == record)
        .map_or([None; 2], |(_, size)| size)
}

fn sized(replacement: ReplacementSize, scale: f64, size: [f64; 2]) -> [f64; 2] {
    [0, 1].map(|axis| replacement[axis].map_or(size[axis], |own| own * scale))
}

fn hugs(sizing: Option<&StackSize>, when_unset: bool) -> bool {
    sizing.map_or(when_unset, |sizing| {
        matches!(
            sizing,
            StackSize::ResizeToFit | StackSize::ResizeToFitWithImplicitSize
        )
    })
}

fn hugged_axes(
    mode: Option<&StackMode>,
    primary: Option<&StackSize>,
    counter: Option<&StackSize>,
) -> [bool; 2] {
    let (primary, counter) = (hugs(primary, true), hugs(counter, false));
    match mode {
        Some(StackMode::Horizontal) => [primary, counter],
        Some(StackMode::Vertical) => [counter, primary],
        _ => [false; 2],
    }
}

#[derive(Default)]
struct SwapperOverrides {
    layer: Vec<NodeChange>,
    parent_mode: Option<StackMode>,
}

impl SwapperOverrides {
    fn read<T>(&self, field: fn(&NodeChange) -> Option<&T>) -> Option<&T> {
        self.layer.iter().rev().find_map(field)
    }
}

fn hugged_after_swap(
    own: Option<&NodeChange>,
    replaced: Option<&NodeChange>,
    replacement: &NodeChange,
    swapper: &SwapperOverrides,
) -> [bool; 2] {
    fn after<'a, T: PartialEq>(
        read: fn(&NodeChange) -> Option<&T>,
        own: Option<&'a NodeChange>,
        replaced: Option<&NodeChange>,
        replacement: &'a NodeChange,
        swapper: &'a SwapperOverrides,
    ) -> Option<&'a T> {
        swapper
            .read(read)
            .or_else(|| {
                own.and_then(read)
                    .filter(|value| replaced.and_then(read) != Some(*value))
            })
            .or_else(|| read(replacement))
    }
    hugged_axes(
        after(NodeChange::stack_mode, own, replaced, replacement, swapper),
        after(
            NodeChange::stack_primary_sizing,
            own,
            replaced,
            replacement,
            swapper,
        ),
        after(
            NodeChange::stack_counter_sizing,
            own,
            replaced,
            replacement,
            swapper,
        ),
    )
}

fn filled_axes(
    record: &NodeChange,
    parent: Option<&NodeChange>,
    swapper: &SwapperOverrides,
) -> [bool; 2] {
    let positioning = swapper
        .read(NodeChange::stack_positioning)
        .or_else(|| record.stack_positioning());
    if positioning == Some(&StackPositioning::Absolute) {
        return [false; 2];
    }
    let grows = swapper
        .layer
        .iter()
        .rev()
        .find_map(NodeChange::stack_child_primary_grow)
        .or_else(|| record.stack_child_primary_grow())
        .is_some_and(|grow| grow > 0.0);
    let stretches = swapper
        .read(NodeChange::stack_child_align_self)
        .or_else(|| record.stack_child_align_self())
        == Some(&StackCounterAlign::Stretch);
    let direction = swapper
        .parent_mode
        .as_ref()
        .or_else(|| parent.and_then(NodeChange::stack_mode));
    match direction {
        Some(StackMode::Horizontal) => [grows, stretches],
        Some(StackMode::Vertical) => [stretches, grows],
        _ => [false; 2],
    }
}

fn matrix(m: &Matrix) -> [f64; 6] {
    [m.m00, m.m01, m.m02, m.m10, m.m11, m.m12]
}

impl Properties<'_> {
    /// Sizes and positions after every step, for every occurrence.
    pub(super) fn replay_geometry(&self) -> crate::Result<TiVec<OccurrenceId, Geometry>> {
        let occurrences = &self.expansion.occurrences;
        let mut geometry: TiVec<OccurrenceId, Geometry> =
            vec![Geometry::default(); occurrences.len()].into();
        let mut placement: TiVec<OccurrenceId, Placement> =
            vec![Placement::default(); occurrences.len()].into();
        // The size each occurrence had before its latest record layer: its component's size.
        let mut before: TiVec<OccurrenceId, Option<[f64; 2]>> =
            vec![None; occurrences.len()].into();
        // Each entry's placement, read once: a component's records place every instance of it.
        let mut read: HashMap<Source, Placed> = HashMap::new();
        let mut replacement_sizes: TiVec<OccurrenceId, SwappedSize> =
            vec![None; occurrences.len()].into();
        for (index, step) in self.expansion.steps.iter().enumerate() {
            match *step {
                Step::Layer(layer) => {
                    if matches!(layer.source, Source::DefaultName(_)) {
                        continue;
                    }
                    let Some(span) = self.span(layer.source)? else {
                        continue;
                    };
                    let at = layer.target;
                    if matches!(layer.source, Source::Record(_))
                        && !layer.only.intersects(FieldFilter::PLACED)
                    {
                        before[at] = geometry[at].size;
                    }
                    let (replacement_size, scale) = match layer.source {
                        Source::Record(record) => {
                            // The scaled record layer reuses the size captured before scaling.
                            if layer.only.contains(FieldFilter::REPLACED_COPIES)
                                && !layer.only.contains(FieldFilter::SCALED)
                            {
                                let size =
                                    self.replacement_size(at, index, record, geometry[at].size)?;
                                replacement_sizes[at] = Some((record, size));
                            }
                            let scaled = layer
                                .only
                                .intersects(FieldFilter::SCALED | FieldFilter::SIZE);
                            (
                                replacement_size_for(replacement_sizes[at], record),
                                if scaled {
                                    self.record_scale(record)
                                } else {
                                    1.0
                                },
                            )
                        }
                        _ => ([None; 2], 1.0),
                    };
                    let placed = match read.entry(layer.source) {
                        Entry::Occupied(found) => found.into_mut(),
                        Entry::Vacant(slot) => slot.insert(self.decode(span)?),
                    }
                    .clone();
                    let (shape, place) = (&mut geometry[at], &mut placement[at]);
                    let unedited = self.swapped_unedited(&layer)?;
                    let kept = |field| keeps(&layer, field) && !unedited.contains(&field);
                    if let Some(size) = placed.size.filter(|_| kept(NodeField::Size)) {
                        shape.size = Some(sized(replacement_size, scale, [size.x, size.y]));
                    }
                    if let Some(transform) = placed.transform.filter(|_| kept(NodeField::Transform))
                    {
                        shape.transform = Some(matrix(&transform));
                    }
                    if let Some(mode) = placed.stack_mode.filter(|_| kept(NodeField::StackMode)) {
                        place.auto_layout =
                            !matches!(mode, StackMode::None | StackMode::Unlisted(_));
                    }
                    if let Some(mode) = placed
                        .stack_positioning
                        .filter(|_| kept(NodeField::StackPositioning))
                    {
                        place.absolute = mode == StackPositioning::Absolute;
                    }
                    if let Some(constraint) = placed
                        .horizontal
                        .filter(|_| kept(NodeField::HorizontalConstraint))
                    {
                        place.horizontal = Some(constraint);
                    }
                    if let Some(constraint) = placed
                        .vertical
                        .filter(|_| kept(NodeField::VerticalConstraint))
                    {
                        place.vertical = Some(constraint);
                    }
                    if let Some(node_type) = placed.r#type.filter(|_| kept(NodeField::Type)) {
                        place.node_type = Some(node_type);
                    }
                    if let Some(target) = placed
                        .target_aspect_ratio
                        .filter(|_| kept(NodeField::TargetAspectRatio))
                    {
                        place.target_aspect_ratio = target.value;
                    }
                    if let Some(resize) = placed
                        .text_auto_resize
                        .filter(|_| kept(NodeField::TextAutoResize))
                    {
                        place.text_auto_resize = Some(resize);
                    }
                    if let Some(fits) = placed
                        .resize_to_fit
                        .filter(|_| kept(NodeField::ResizeToFit))
                    {
                        place.resize_to_fit = fits;
                    }
                }
                Step::Scale { owner, factor } => {
                    let end = occurrences[owner].end;
                    for shape in &mut geometry[owner..end] {
                        if let Some(size) = &mut shape.size {
                            size[0] *= factor;
                            size[1] *= factor;
                        }
                        if let Some(transform) = &mut shape.transform {
                            transform[2] *= factor;
                            transform[5] *= factor;
                        }
                    }
                }
                Step::Resize { owner, record } => {
                    let Some(base) = before[owner] else {
                        continue;
                    };
                    let placed: Placed = self.decode(self.index.records[record].span)?;
                    let Some(after) = placed.size else {
                        continue;
                    };
                    let scale = self.record_scale(record);
                    let base = [base[0] * scale, base[1] * scale];
                    let replacement_size = replacement_size_for(replacement_sizes[owner], record);
                    let after = sized(replacement_size, scale, [after.x, after.y]);
                    self.resize(&mut geometry, &placement, owner, base, after);
                }
            }
        }
        Ok(geometry)
    }

    /// An invalid scale is none, as expansion treats it.
    fn record_scale(&self, record: RecordId) -> f64 {
        let scale = f64::from(self.index.records[record].scale);
        if scale.is_finite() && scale > 0.0 {
            scale
        } else {
            1.0
        }
    }

    /// The size a swapped record's replacement binds or hugs to, from the layers its expansion
    /// applied to the occurrence before the record's own, on each axis the record leaves to it.
    fn replacement_size(
        &self,
        at: OccurrenceId,
        before_step: usize,
        swapped: RecordId,
        size: Option<[f64; 2]>,
    ) -> crate::Result<ReplacementSize> {
        let Some(size) = size else {
            return Ok([None; 2]);
        };
        let mut replacement = Replay::new();
        let target = usize::from(at);
        let layers =
            &self.layers[self.layer_start[target] as usize..self.layer_start[target + 1] as usize];
        for &step in layers
            .iter()
            .take_while(|&&step| (step as usize) < before_step)
        {
            if let Step::Layer(layer) = self.expansion.steps[step as usize] {
                replacement.layer(self, layer)?;
            }
        }
        let record = self.prepared(swapped)?;
        let replaced = match record {
            Some(_) => self
                .index
                .find(self.index.records[swapped].component)
                .map(|replaced| self.prepared(replaced))
                .transpose()?
                .flatten(),
            None => None,
        };
        let own = record.as_deref().map_or_else(Vec::new, |record| {
            maps::own_consumption(record, replaced.as_deref())
        });
        let parent_id = self.index.find(self.index.records[swapped].parent);
        let parent = parent_id
            .map(|parent| self.prepared(parent))
            .transpose()?
            .flatten();
        let swapper = self.swapper_overrides(at, swapped, parent_id)?;
        let hugged = hugged_after_swap(
            record.as_deref(),
            replaced.as_deref(),
            &replacement.props,
            &swapper,
        );
        let filled = record.as_deref().map_or([false; 2], |record| {
            filled_axes(record, parent.as_deref(), &swapper)
        });
        let bindings = maps::consumption(&replacement.props);
        let names = |entry: &VariableDataMapEntry, field: &VariableField| {
            maps::field_of(entry) == Some(field)
        };
        let own_binds = |field: &VariableField| own.iter().any(|entry| names(entry, field));
        let binds = |field: &VariableField| {
            bindings
                .iter()
                .any(|entry| names(entry, field) && maps::references_variable(entry))
                && !own_binds(field)
        };
        let takes = |axis: usize, field: VariableField| {
            binds(&field) || (hugged[axis] && !filled[axis] && !own_binds(&field))
        };
        Ok([
            takes(0, VariableField::Width).then_some(size[0]),
            takes(1, VariableField::Height).then_some(size[1]),
        ])
    }

    fn swapper_overrides(
        &self,
        at: OccurrenceId,
        swapped: RecordId,
        parent: Option<RecordId>,
    ) -> crate::Result<SwapperOverrides> {
        let Some(declared) = self.expansion.swapped_by.get(&(at, swapped)) else {
            return Ok(SwapperOverrides::default());
        };
        let index = self.index;
        let path = &index.guids[index.overrides[declared.entry as usize].path.range()];
        let Some((_, instance_path)) = path.split_last() else {
            return Ok(SwapperOverrides::default());
        };
        let overrides_at = |at_path: &[u64]| -> crate::Result<Vec<NodeChange>> {
            index.records[declared.owner]
                .overrides
                .range()
                .map(|entry| &index.overrides[entry])
                .filter(|entry| entry.has_properties && index.guids[entry.path.range()] == *at_path)
                .map(|entry| self.decode(entry.span))
                .collect()
        };
        let mode_at = |at_path: &[u64]| -> crate::Result<Option<StackMode>> {
            Ok(overrides_at(at_path)?
                .iter()
                .rev()
                .find_map(|entry| entry.stack_mode().cloned()))
        };
        let parent_mode = match parent.map(|parent| &index.records[parent]) {
            None => None,
            Some(root) if root.ty == index.ids.symbol && instance_path.is_empty() => self
                .prepared(declared.owner)?
                .and_then(|owner| owner.stack_mode().cloned()),
            Some(root) if root.ty == index.ids.symbol => mode_at(instance_path)?,
            Some(frame) => [frame.guid, frame.override_key]
                .into_iter()
                .filter(|&key| key != NO_GUID)
                .map(|key| mode_at(&[instance_path, &[key]].concat()))
                .find_map(Result::transpose)
                .transpose()?,
        };
        Ok(SwapperOverrides {
            layer: overrides_at(path)?,
            parent_mode,
        })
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
        let auto_layout = placement[root].auto_layout;
        let children: Vec<OccurrenceId> = self.expansion.children_of(root).collect();
        for at in children {
            if auto_layout && !placement[at].absolute {
                continue;
            }
            let Some(size) = geometry[at].size else {
                continue;
            };
            let transform = geometry[at].transform.unwrap_or(IDENTITY);
            let place = &placement[at];
            let (x, y) = keep_locked_ratio(
                constrained(
                    place.horizontal.as_ref(),
                    transform[2],
                    size[0],
                    before[0],
                    after[0],
                ),
                constrained(
                    place.vertical.as_ref(),
                    transform[5],
                    size[1],
                    before[1],
                    after[1],
                ),
                place,
            );
            let resized = [x.size, y.size];
            self.resize(geometry, placement, at, size, resized);
            geometry[at].size = Some(resized);
            geometry[at].transform = Some(placed_transform(transform, x, y));
        }
    }
}
