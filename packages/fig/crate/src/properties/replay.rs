//! One occurrence's fields, its layers applied in order (`occurrence/create.ts` and
//! `occurrence/claims.ts` in `packages/fig/src/instance-overrides/`).

use super::{Named, Properties, cleared, maps, records, styles};
use crate::expand::{Bound, FieldFilter, Layer, Source};
use crate::kiwi::Span;
use crate::model::{
    DerivedTextData, FontVariantNumericFigure, FontVariantNumericSpacing, NodeChange, NodeField,
    TextData,
};

/// Fields that change how text is shaped, so a claim changing one drops the glyphs a component
/// saved (`SHAPING_FIELDS` in `text-provenance.ts`).
const SHAPING_FIELDS: &[NodeField] = &[
    NodeField::FontSize,
    NodeField::FontName,
    NodeField::FontVariations,
    NodeField::DetachOpticalSizeFromFontSize,
    NodeField::LetterSpacing,
    NodeField::LineHeight,
    NodeField::TextCase,
    NodeField::TextAlignHorizontal,
    NodeField::TextAlignVertical,
    NodeField::TextAutoResize,
    NodeField::StyleIdForText,
    NodeField::FontVariantNumericFigure,
    NodeField::FontVariantNumericSpacing,
    NodeField::FontVariantCommonLigatures,
    NodeField::FontVariantContextualLigatures,
];

/// An occurrence's fields as its layers are applied, with what later layers read of earlier ones.
pub struct Replay {
    pub props: NodeChange,
    /// Whether a claim has named the layer, which then keeps that name when swapped.
    has_own_name: bool,
    /// The name before the latest record layer: the one its component gave it.
    name_before: Option<String>,
    /// The latest record layer's own text, which a bound text property writes its characters into.
    own_text: Option<TextData>,
    bound: Option<Bound>,
}

impl Replay {
    pub fn new() -> Self {
        Self {
            props: NodeChange::default(),
            has_own_name: false,
            name_before: None,
            own_text: None,
            bound: None,
        }
    }

    pub fn layer(&mut self, properties: &Properties<'_>, layer: Layer) -> crate::Result<()> {
        match layer.source {
            Source::Bound(at) => self.bind(properties, properties.expansion.bound[at as usize]),
            Source::DefaultName(record) => {
                if self.has_own_name {
                    return Ok(());
                }
                // The variant set's name, else the replacement's own; a replacement without a
                // name leaves the layer none.
                let set = match record {
                    Some(record) => {
                        let named: Named =
                            properties.decode(properties.index.records[record].span)?;
                        named.name
                    }
                    None => None,
                };
                self.props
                    .set_name(set.or_else(|| self.name_before.clone()));
            }
            Source::Assignments(list) => {
                self.props
                    .set_component_prop_assignments(Some(properties.assignments(list)?));
            }
            source => self.entry(properties, layer, source)?,
        }
        Ok(())
    }

    /// The values the record's component properties bind replace its own
    /// (`bindSourceProperties` in `bindings/properties.ts`).
    fn bind(&mut self, properties: &Properties<'_>, bound: Bound) {
        self.bound = Some(bound);
        if let Some((visible, _)) = bound.visible {
            self.props.set_visible(Some(visible));
        }
        if let Some((text, _)) = bound.text {
            let (data, same) = bound_text(properties, self.own_text.clone(), text);
            // Glyphs the record saved are for its own characters.
            if !same {
                self.props.set_derived_text_data(None);
            }
            self.props.set_text_data(Some(data));
        }
    }

    /// A record's, property layer's, or derived entry's fields over the ones before them.
    fn entry(
        &mut self,
        properties: &Properties<'_>,
        layer: Layer,
        source: Source,
    ) -> crate::Result<()> {
        let Some(span) = properties.span(source)? else {
            return Ok(());
        };
        // A property layer, or an instance's claim on its own modes, is a claim.
        let claim =
            matches!(source, Source::Override(_)) || layer.only.contains(FieldFilter::MODES);
        let own =
            matches!(source, Source::Record(_)) && !layer.only.intersects(FieldFilter::PLACED);
        if own {
            self.name_before = self.props.name().cloned();
        }
        let mut gone = styles::Cleared::new();
        let mut patch = properties.layer_fields(span, &layer, &mut gone)?;
        if let (true, Source::Record(record)) =
            (layer.only.contains(FieldFilter::REPLACED_COPIES), source)
            && let Some(replaced) = properties
                .index
                .find(properties.index.records[record].component)
            && let Some(replaced) = properties.prepared(replaced)?
        {
            maps::drop_replaced_consumption(&mut patch, &replaced);
        }
        if layer.only.contains(FieldFilter::REPLACED_MODES) {
            let replaced = properties
                .index
                .find(properties.index.records[layer.record].component)
                .map(|replaced| properties.prepared(replaced))
                .transpose()?
                .flatten();
            maps::keep_own_modes(&mut patch, replaced.as_deref(), &self.props, claim);
        }
        // An outer owner's assignment supersedes an inner owner's explicit value.
        if let Some(bound) = self.bound.filter(|_| claim) {
            let superseded = |rank: Option<u32>| rank.is_some_and(|rank| rank < layer.rank);
            if superseded(bound.visible.map(|(_, rank)| rank)) {
                patch.set_visible(None);
            }
            if superseded(bound.text.map(|(_, rank)| rank)) {
                patch.set_text_data(None);
            }
        }
        if let (true, Source::Record(record)) = (own, source)
            && let Some(definitions) = patch.component_prop_defs_mut()
        {
            records::inherit(definitions, &properties.ancestor_definitions(record)?);
        }
        // A scaled instance restores its own distances from its record as its component
        // properties bound it: the bound text, and no glyphs saved for other characters.
        if layer.only.contains(FieldFilter::SCALED)
            && !layer.only.contains(FieldFilter::INHERITED)
            && let Some((text, _)) = self.bound.and_then(|bound| bound.text)
        {
            let own = patch.take_text_data();
            let (data, same) = bound_text(properties, own, text);
            if !same {
                patch.set_derived_text_data(None);
            }
            patch.set_text_data(Some(data));
        }
        if own {
            self.own_text = patch.text_data().cloned();
        }
        if claim {
            styles::yield_to_text_style(&mut self.props, &mut patch, &mut gone, &|reference| {
                properties.style(reference)
            });
            if patch.is_empty() && gone.is_empty() {
                return Ok(());
            }
            // Completed from the record the claim lands on, as the reader prepares it.
            if cleared::clears_a_style(&patch) {
                let source = properties.prepared(layer.record)?.unwrap_or_default();
                cleared::complete(&mut patch, &mut self.props, &source);
            }
        }
        // Variable maps merge with the ones below rather than replace them.
        let consumption = (own || claim)
            .then(|| maps::merge_consumption(&self.props, &patch))
            .flatten();
        let modes = claim
            .then(|| maps::merge_modes(&self.props, &patch))
            .flatten();
        if claim {
            invalidate_text(&mut self.props, &patch, &gone);
            self.has_own_name |= patch.name().is_some();
        }
        self.props.overlay(patch);
        for field in gone {
            self.props.clear(field);
        }
        if let Some(map) = consumption {
            self.props.set_parameter_consumption_map(Some(map));
        }
        if let Some(map) = modes {
            self.props.set_variable_mode_by_set_map(Some(map));
        }
        Ok(())
    }
}

/// A record's text with the characters a text property binds, and whether they are its own.
fn bound_text(properties: &Properties<'_>, own: Option<TextData>, text: Span) -> (TextData, bool) {
    let characters = crate::kiwi::text(&properties.message[text.range()]).into_owned();
    let mut data = own.unwrap_or_default();
    let same = data.characters.as_deref() == Some(characters.as_str());
    data.characters = Some(characters);
    (data, same)
}

/// Drops saved glyphs when a claim changes the text or how it is shaped and brings no glyphs of
/// its own (`invalidateInheritedTextData` in `text-provenance.ts`).
fn invalidate_text(props: &mut NodeChange, patch: &NodeChange, cleared: &[NodeField]) {
    if patch.derived_text_data().is_some() {
        return;
    }
    // The claim's text changes the layer's where laying it over the layer's changes it.
    let changed_text = patch.text_data().is_some_and(|text| {
        let current = props.text_data().cloned().unwrap_or_default();
        let mut changed = current.clone();
        changed.overlay(text.clone());
        changed != current
    });
    // A field the claim clears changes the layer's where the layer has it.
    let changed_shape = SHAPING_FIELDS.iter().any(|&field| {
        if !patch.has(field) && !cleared.contains(&field) {
            return false;
        }
        match field {
            NodeField::FontVariantNumericFigure => {
                let normal = FontVariantNumericFigure::Normal;
                props.font_variant_numeric_figure().unwrap_or(&normal)
                    != patch.font_variant_numeric_figure().unwrap_or(&normal)
            }
            NodeField::FontVariantNumericSpacing => {
                let normal = FontVariantNumericSpacing::Normal;
                props.font_variant_numeric_spacing().unwrap_or(&normal)
                    != patch.font_variant_numeric_spacing().unwrap_or(&normal)
            }
            _ => !props.same(patch, field),
        }
    });
    if changed_text {
        props.set_derived_text_data(None);
    } else if changed_shape {
        let fonts = props
            .derived_text_data()
            .and_then(|data| data.font_meta_data.as_ref())
            .filter(|fonts| !fonts.is_empty());
        props.set_derived_text_data(fonts.map(|fonts| DerivedTextData {
            font_meta_data: Some(fonts.clone()),
            ..Default::default()
        }));
    }
}
