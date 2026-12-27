//! Sizes and positions replayed for a whole page: an instance placed at another size than its
//! component moves and resizes its layers by their own constraints and sizes
//! (`packages/fig/src/instance-overrides/resize.ts`), and a uniform scale multiplies them
//! (`scale/layout.ts`).

use core::ops::Range;
use std::collections::hash_map::Entry;
use std::collections::{BTreeMap, HashMap};

use serde::Deserialize;
use typed_index_collections::{TiSlice, TiVec};

use super::{Properties, Replay, keeps, maps};
use crate::expand::{FieldFilter, OccurrenceId, Source, Step};
use crate::index::RecordId;
use crate::model::{
    ConstraintType, Matrix, NodeField, NodeType, OptionalVector, StackCounterAlign, StackMode,
    StackPositioning, StackSize, TextAutoResize, VariableDataMapEntry, VariableField, Vector,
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
    #[serde(rename = "stackPrimarySizing")]
    stack_primary_sizing: Option<StackSize>,
    #[serde(rename = "stackCounterSizing")]
    stack_counter_sizing: Option<StackSize>,
    #[serde(rename = "stackChildPrimaryGrow")]
    stack_child_primary_grow: Option<f64>,
    #[serde(rename = "stackChildAlignSelf")]
    stack_child_align_self: Option<StackCounterAlign>,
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
    stack_mode: Option<StackMode>,
    primary_sizing: Option<StackSize>,
    counter_sizing: Option<StackSize>,
    grow: Option<f64>,
    align_self: Option<StackCounterAlign>,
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

    /// The axes, x then y, its auto layout hugs (`huggedAxes`).
    fn hugged_axes(&self) -> [bool; 2] {
        let hugs = |sizing: Option<&StackSize>, when_unset: bool| {
            sizing.map_or(when_unset, |sizing| {
                matches!(
                    sizing,
                    StackSize::ResizeToFit | StackSize::ResizeToFitWithImplicitSize
                )
            })
        };
        let primary = hugs(self.primary_sizing.as_ref(), true);
        let counter = hugs(self.counter_sizing.as_ref(), false);
        match self.stack_mode {
            Some(StackMode::Horizontal) => [primary, counter],
            Some(StackMode::Vertical) => [counter, primary],
            _ => [false; 2],
        }
    }

    /// The axes, x then y, it fills in a parent stacking in `direction` (`filledAxes`).
    fn filled_axes(&self, direction: Option<&StackMode>) -> [bool; 2] {
        if self.absolute {
            return [false; 2];
        }
        let grows = self.grow.is_some_and(|grow| grow > 0.0);
        let stretches = self.align_self == Some(StackCounterAlign::Stretch);
        match direction {
            Some(StackMode::Horizontal) => [grows, stretches],
            Some(StackMode::Vertical) => [stretches, grows],
            _ => [false; 2],
        }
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

/// Runs a step that resizes layers by their constraints, and follows it for the waiting
/// instances in `range` (`followResize`): one it resizes has its own layers resized with it,
/// while the size an owner left it is what the fit compares.
fn follow_resize(
    waiting: &mut Waiting,
    range: Range<OccurrenceId>,
    geometry: &mut TiVec<OccurrenceId, Geometry>,
    step: impl FnOnce(&mut TiVec<OccurrenceId, Geometry>),
) {
    let before: Vec<(OccurrenceId, Option<[f64; 2]>)> = waiting
        .range(range)
        .map(|(&at, _)| (at, geometry[at].size))
        .collect();
    step(geometry);
    for (at, from) in before {
        let (Some(from), Some(to)) = (from, geometry[at].size) else {
            continue;
        };
        if from == to {
            continue;
        }
        if let Some(fit) = waiting.get_mut(&at) {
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

fn replacement_size_for(swapped: SwappedSize, record: RecordId) -> BoundReplacementSize {
    swapped
        .filter(|(owner, _)| *owner == record)
        .map_or([None; 2], |(_, size)| size)
}

fn sized(replacement: BoundReplacementSize, scale: f64, size: [f64; 2]) -> [f64; 2] {
    [0, 1].map(|axis| replacement[axis].map_or(size[axis], |own| own * scale))
}

fn matrix(m: &Matrix) -> [f64; 6] {
    [m.m00, m.m01, m.m02, m.m10, m.m11, m.m12]
}

impl Properties<'_> {
    /// Sizes and positions after every step, for every occurrence.
    #[expect(
        clippy::too_many_lines,
        reason = "the steps replay in the reader's order over the same sizes and waiting instances"
    )]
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
        let mut waiting = Waiting::new();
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
                                let size = self.bound_replacement_size(
                                    at,
                                    index,
                                    record,
                                    geometry[at].size,
                                )?;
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
                        place.stack_mode = Some(mode);
                    }
                    if let Some(sizing) = placed
                        .stack_primary_sizing
                        .filter(|_| kept(NodeField::StackPrimarySizing))
                    {
                        place.primary_sizing = Some(sizing);
                    }
                    if let Some(sizing) = placed
                        .stack_counter_sizing
                        .filter(|_| kept(NodeField::StackCounterSizing))
                    {
                        place.counter_sizing = Some(sizing);
                    }
                    if let Some(grow) = placed
                        .stack_child_primary_grow
                        .filter(|_| kept(NodeField::StackChildPrimaryGrow))
                    {
                        place.grow = Some(grow);
                    }
                    if let Some(align) = placed
                        .stack_child_align_self
                        .filter(|_| kept(NodeField::StackChildAlignSelf))
                    {
                        place.align_self = Some(align);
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
                    // A scale changes what a waiting fit compares, as it does the layers.
                    for fit in waiting.range_mut(owner..end).map(|(_, fit)| fit) {
                        for size in [
                            &mut fit.replacement,
                            &mut fit.laid_out,
                            &mut fit.children_at,
                        ] {
                            size[0] *= factor;
                            size[1] *= factor;
                        }
                    }
                }
                Step::Resize {
                    owner,
                    record,
                    swapped,
                } => {
                    let Some(base) = before[owner] else {
                        continue;
                    };
                    let placed: Placed = self.decode(self.index.records[record].span)?;
                    let scale = self.record_scale(record);
                    let base = [base[0] * scale, base[1] * scale];
                    let laid_out = match placed.size {
                        Some(after) => {
                            let replacement =
                                replacement_size_for(replacement_sizes[owner], record);
                            let after = sized(replacement, scale, [after.x, after.y]);
                            let range = owner..occurrences[owner].end;
                            follow_resize(&mut waiting, range, &mut geometry, |geometry| {
                                self.resize(geometry, &placement, owner, base, after);
                            });
                            after
                        }
                        // A record that keeps no size stays as its replacement placed it.
                        None => geometry[owner].size.unwrap_or(base),
                    };
                    if swapped {
                        waiting.insert(
                            owner,
                            Fitted {
                                replacement: base,
                                laid_out,
                                children_at: laid_out,
                            },
                        );
                    }
                }
                Step::Fit { swapped, record } => {
                    let Some(Fitted {
                        replacement,
                        laid_out,
                        children_at,
                    }) = waiting.remove(&swapped)
                    else {
                        continue;
                    };
                    let current = geometry[swapped].size.unwrap_or(laid_out);
                    let place = &placement[swapped];
                    let parent = occurrences[swapped].parent;
                    let direction = (parent != OccurrenceId::NONE)
                        .then(|| placement[parent].stack_mode.as_ref())
                        .flatten();
                    let hugged = place.hugged_axes();
                    let filled = place.filled_axes(direction);
                    let own = self.own_size_bindings(record)?;
                    let size = [0, 1].map(|axis| {
                        let takes = hugged[axis]
                            && !filled[axis]
                            && !own[axis]
                            && current[axis] == laid_out[axis];
                        if takes {
                            replacement[axis]
                        } else {
                            current[axis]
                        }
                    });
                    let range = swapped..occurrences[swapped].end;
                    follow_resize(&mut waiting, range, &mut geometry, |geometry| {
                        self.resize(geometry, &placement, swapped, children_at, size);
                    });
                    geometry[swapped].size = Some(size);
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
