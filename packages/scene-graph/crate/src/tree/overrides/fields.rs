//! The layer fields an instance's record can claim, by the names the scene graph gives them
//! (`OVERRIDE_FIELDS` in `packages/fig/src/instance-overrides/fields.ts`).

use open_pencil_fig::index::NO_GUID;
use open_pencil_fig::model::{NodeChange, NodeField};
use open_pencil_fig::properties::Claim;

use crate::records::style_id;

/// Each record field with the layer fields it sets.
const CLAIMED: &[(NodeField, &[&str])] = &[
    (NodeField::Name, &["name"]),
    (NodeField::Opacity, &["opacity"]),
    (NodeField::FontSize, &["fontSize"]),
    (NodeField::Visible, &["visible"]),
    (NodeField::VariableModeBySetMap, &["variableModes"]),
    (
        NodeField::TextData,
        &["text", "styleRuns", "textParagraphs"],
    ),
    (NodeField::StyleIdForText, &["textStyleId"]),
    (NodeField::FillPaints, &["fills"]),
    (NodeField::StrokePaints, &["strokes"]),
    (NodeField::Size, &["width", "height"]),
    (NodeField::TargetAspectRatio, &["targetAspectRatio"]),
    (NodeField::StackSpacing, &["itemSpacing"]),
    (NodeField::StackCounterSpacing, &["counterAxisSpacing"]),
    (NodeField::StackHorizontalPadding, &["paddingLeft"]),
    (NodeField::StackVerticalPadding, &["paddingTop"]),
    (NodeField::StackPaddingRight, &["paddingRight"]),
    (NodeField::StackPaddingBottom, &["paddingBottom"]),
    (NodeField::GridColumnGap, &["gridColumnGap"]),
    (NodeField::GridRowGap, &["gridRowGap"]),
    (NodeField::GridColumnsSizing, &["gridTemplateColumns"]),
    (NodeField::GridRowsSizing, &["gridTemplateRows"]),
    (NodeField::TextAutoResize, &["textAutoResize"]),
    (NodeField::StackChildPrimaryGrow, &["layoutGrow"]),
    (NodeField::StackPrimarySizing, &["primaryAxisSizing"]),
    (NodeField::StackCounterSizing, &["counterAxisSizing"]),
    (NodeField::StackChildAlignSelf, &["layoutAlignSelf"]),
    (NodeField::CornerRadius, &["cornerRadius"]),
    (NodeField::RectangleTopLeftCornerRadius, &["topLeftRadius"]),
    (
        NodeField::RectangleTopRightCornerRadius,
        &["topRightRadius"],
    ),
    (
        NodeField::RectangleBottomRightCornerRadius,
        &["bottomRightRadius"],
    ),
    (
        NodeField::RectangleBottomLeftCornerRadius,
        &["bottomLeftRadius"],
    ),
    (
        NodeField::RectangleCornerRadiiIndependent,
        &["independentCorners"],
    ),
    (NodeField::CornerSmoothing, &["cornerSmoothing"]),
    (NodeField::ArcData, &["arcData"]),
    (NodeField::Transform3d, &["transform3d"]),
    (NodeField::TransformOrigin, &["transformOrigin"]),
    (NodeField::Scene3d, &["scene3d"]),
    (NodeField::Count, &["pointCount"]),
    (NodeField::StarInnerScale, &["starInnerRadius"]),
    (NodeField::StrokeWeight, &["strokeWeight"]),
    (NodeField::StrokeAlign, &["strokeAlign"]),
    (NodeField::BorderTopWeight, &["borderTopWeight"]),
    (NodeField::BorderRightWeight, &["borderRightWeight"]),
    (NodeField::BorderBottomWeight, &["borderBottomWeight"]),
    (NodeField::BorderLeftWeight, &["borderLeftWeight"]),
    (
        NodeField::BorderStrokeWeightsIndependent,
        &["independentStrokeWeights"],
    ),
    (NodeField::StrokeCap, &["strokeCap"]),
    (NodeField::StrokeJoin, &["strokeJoin"]),
    (NodeField::MiterLimit, &["strokeMiterLimit"]),
    (NodeField::DashPattern, &["dashPattern"]),
    (NodeField::BlendMode, &["blendMode"]),
    (NodeField::Effects, &["effects"]),
    (NodeField::Locked, &["locked"]),
    (NodeField::LayoutGrids, &["layoutGrids"]),
    (NodeField::MinSize, &["minWidth", "minHeight"]),
    (NodeField::MaxSize, &["maxWidth", "maxHeight"]),
    (NodeField::StackWrap, &["layoutWrap"]),
    (NodeField::StackReverseZIndex, &["itemReverseZIndex"]),
    (NodeField::FrameMaskDisabled, &["clipsContent"]),
    (NodeField::StyleIdForGrid, &["gridStyleId"]),
    (NodeField::StyleIdForFill, &["fillStyleId"]),
    (NodeField::StyleIdForStrokeFill, &["strokeStyleId"]),
    (NodeField::StyleIdForEffect, &["effectStyleId"]),
    (NodeField::StackPrimaryAlignItems, &["primaryAxisAlign"]),
    (NodeField::StackCounterAlignItems, &["counterAxisAlign"]),
    (NodeField::StackPositioning, &["layoutPositioning"]),
    (NodeField::BordersTakeSpace, &["strokesIncludedInLayout"]),
    (
        NodeField::FontName,
        &["fontFamily", "fontWeight", "italic", "fontStyle"],
    ),
    (NodeField::FontVariations, &["fontVariations"]),
    (
        NodeField::DetachOpticalSizeFromFontSize,
        &["opticalSizeFromFontSize"],
    ),
    (NodeField::LineHeight, &["lineHeight"]),
    (NodeField::LetterSpacing, &["letterSpacing"]),
    (NodeField::ParagraphSpacing, &["paragraphSpacing"]),
    (NodeField::TextCase, &["textCase"]),
    (NodeField::TextDecoration, &["textDecoration"]),
    (NodeField::FontVariantCommonLigatures, &["fontFeatures"]),
    (NodeField::FontVariantContextualLigatures, &["fontFeatures"]),
    (
        NodeField::FontVariantDiscretionaryLigatures,
        &["fontFeatures"],
    ),
    (NodeField::FontVariantHistoricalLigatures, &["fontFeatures"]),
    (NodeField::FontVariantOrdinal, &["fontFeatures"]),
    (NodeField::FontVariantSlashedZero, &["fontFeatures"]),
    (NodeField::FontVariantNumericFigure, &["fontFeatures"]),
    (NodeField::FontVariantNumericSpacing, &["fontFeatures"]),
    (NodeField::FontVariantNumericFraction, &["fontFeatures"]),
    (NodeField::FontVariantCaps, &["fontFeatures"]),
    (NodeField::FontVariantPosition, &["fontFeatures"]),
    (NodeField::ToggledOnOtFeatures, &["fontFeatures"]),
    (NodeField::ToggledOffOtFeatures, &["fontFeatures"]),
    (NodeField::ParagraphIndent, &["paragraphIndent"]),
    (NodeField::ListSpacing, &["listSpacing"]),
    (NodeField::HangingList, &["hangingList"]),
    (NodeField::LeadingTrim, &["leadingTrim"]),
    (NodeField::TextDecorationStyle, &["textDecorationStyle"]),
    (
        NodeField::TextDecorationThickness,
        &["textDecorationThickness"],
    ),
    (NodeField::TextUnderlineOffset, &["textUnderlineOffset"]),
    (
        NodeField::TextDecorationFillPaints,
        &["textDecorationFills"],
    ),
    (NodeField::TextDecorationSkipInk, &["textDecorationSkipInk"]),
    (NodeField::TextAlignHorizontal, &["textAlignHorizontal"]),
    (NodeField::TextAlignVertical, &["textAlignVertical"]),
    (NodeField::TextTruncation, &["textTruncation"]),
    (NodeField::MaxLines, &["maxLines"]),
];

/// Whether a claim sets a field of the layer it lands on, whose fields are `layer`: text only
/// with its characters, and a text style only where the layer took one or the claim clears the
/// component's, rather than one the file lacks (`claimApplies`).
fn applies(claim: &NodeChange, field: NodeField, layer: &NodeChange) -> bool {
    match field {
        NodeField::TextData => claim
            .text_data()
            .is_some_and(|text| text.characters.is_some()),
        NodeField::StyleIdForText => {
            let claimed = claim
                .style_id_for_text()
                .and_then(|style| style.guid.as_ref());
            style_id(layer.style_id_for_text()).is_some()
                || claimed.is_some_and(|guid| guid.packed() == NO_GUID)
        }
        _ => true,
    }
}

/// The layer fields a claim sets on the layer it lands on, whose fields are `layer`.
pub fn claimed_fields(claim: &Claim, layer: &NodeChange) -> impl Iterator<Item = &'static str> {
    CLAIMED
        .iter()
        .filter(|&&(field, _)| claim.fields.has(field) || claim.cleared.contains(&field))
        .filter(|&&(field, _)| applies(&claim.fields, field, layer))
        .flat_map(|&(_, names)| names.iter().copied())
}
