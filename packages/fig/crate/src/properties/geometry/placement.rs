//! What a layer's entries say of how a resize places it.

use serde::Deserialize;
use serde::de::IgnoredAny;

use crate::constraints::locked_ratio;
use crate::model::{
    ConstraintType, Matrix, NodeField, NodeType, OptionalVector, StackCounterAlign, StackMode,
    StackPositioning, StackSize, TextAutoResize, Vector,
};

/// The fields of an entry the replay reads; the rest are skipped in the bytes.
#[derive(Deserialize, Default, Clone)]
#[serde(default)]
pub(in crate::properties) struct Placed {
    pub(super) size: Option<Vector>,
    pub(super) transform: Option<Matrix>,
    #[serde(rename = "stackMode")]
    pub(super) stack_mode: Option<StackMode>,
    #[serde(rename = "stackPositioning")]
    pub(super) stack_positioning: Option<StackPositioning>,
    #[serde(rename = "stackPrimarySizing")]
    pub(super) stack_primary_sizing: Option<StackSize>,
    #[serde(rename = "stackCounterSizing")]
    pub(super) stack_counter_sizing: Option<StackSize>,
    #[serde(rename = "stackChildPrimaryGrow")]
    pub(super) stack_child_primary_grow: Option<f64>,
    #[serde(rename = "stackChildAlignSelf")]
    pub(super) stack_child_align_self: Option<StackCounterAlign>,
    #[serde(rename = "horizontalConstraint")]
    pub(super) horizontal: Option<ConstraintType>,
    #[serde(rename = "verticalConstraint")]
    pub(super) vertical: Option<ConstraintType>,
    pub(super) r#type: Option<NodeType>,
    #[serde(rename = "targetAspectRatio")]
    pub(super) target_aspect_ratio: Option<OptionalVector>,
    #[serde(rename = "textAutoResize")]
    pub(super) text_auto_resize: Option<TextAutoResize>,
    #[serde(rename = "resizeToFit")]
    pub(super) resize_to_fit: Option<bool>,
    #[serde(rename = "fillGeometry")]
    pub(super) fill_geometry: Option<IgnoredAny>,
    #[serde(rename = "strokeGeometry")]
    pub(super) stroke_geometry: Option<IgnoredAny>,
}

/// What a resize reads of a layer besides its geometry, as its layers leave it.
#[derive(Clone, Default)]
pub(super) struct Placement {
    pub(super) stack_mode: Option<StackMode>,
    primary_sizing: Option<StackSize>,
    counter_sizing: Option<StackSize>,
    grow: Option<f64>,
    align_self: Option<StackCounterAlign>,
    positioning: Option<StackPositioning>,
    pub(super) horizontal: Option<ConstraintType>,
    pub(super) vertical: Option<ConstraintType>,
    pub(super) node_type: Option<NodeType>,
    target_aspect_ratio: Option<OptionalVector>,
    text_auto_resize: Option<TextAutoResize>,
    resize_to_fit: Option<bool>,
}

impl Placement {
    /// Takes the fields an entry sets, of those `kept` says its layer applies.
    pub(super) fn take(&mut self, entry: Placed, kept: impl Fn(NodeField) -> bool) {
        fn put<T>(into: &mut Option<T>, value: Option<T>, kept: impl FnOnce() -> bool) {
            if value.is_some() && kept() {
                *into = value;
            }
        }
        macro_rules! take {
            ($($field:ident <- $from:ident: $name:ident),* $(,)?) => {
                $(put(&mut self.$field, entry.$from, || kept(NodeField::$name));)*
            };
        }
        take! {
            stack_mode <- stack_mode: StackMode,
            primary_sizing <- stack_primary_sizing: StackPrimarySizing,
            counter_sizing <- stack_counter_sizing: StackCounterSizing,
            grow <- stack_child_primary_grow: StackChildPrimaryGrow,
            align_self <- stack_child_align_self: StackChildAlignSelf,
            positioning <- stack_positioning: StackPositioning,
            horizontal <- horizontal: HorizontalConstraint,
            vertical <- vertical: VerticalConstraint,
            node_type <- r#type: Type,
            target_aspect_ratio <- target_aspect_ratio: TargetAspectRatio,
            text_auto_resize <- text_auto_resize: TextAutoResize,
            resize_to_fit <- resize_to_fit: ResizeToFit,
        }
    }

    pub(super) fn has_auto_layout(&self) -> bool {
        !matches!(
            self.stack_mode,
            None | Some(StackMode::None | StackMode::Unlisted(_))
        )
    }

    pub(super) fn is_absolute(&self) -> bool {
        self.positioning == Some(StackPositioning::Absolute)
    }

    pub(super) fn aspect_ratio(&self) -> Option<f64> {
        let sized_by_content = !matches!(self.text_auto_resize, None | Some(TextAutoResize::None));
        let holds = match self.node_type {
            Some(NodeType::Document | NodeType::Variable | NodeType::Group) => false,
            Some(NodeType::Frame) => !self.is_frame_stored_group(),
            Some(NodeType::Text | NodeType::TextPath) => !sized_by_content,
            _ => true,
        };
        let target = self.target_aspect_ratio.as_ref()?.value.as_ref()?;
        locked_ratio(target).filter(|_| holds)
    }

    fn is_frame_stored_group(&self) -> bool {
        self.resize_to_fit == Some(true) && !self.has_auto_layout()
    }

    /// The axes, x then y, its auto layout hugs (`huggedAxes`).
    pub(super) fn hugged_axes(&self) -> [bool; 2] {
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
    pub(super) fn filled_axes(&self, direction: Option<&StackMode>) -> [bool; 2] {
        if self.is_absolute() {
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
