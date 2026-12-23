//! Which records a page needs (`collectSceneDependencies` in
//! `packages/fig/src/document/dependency-closure.ts`): its own, those of the components, slot
//! content, styles, shaders, and pattern sources they name, and the containers above each.

use std::collections::HashMap;

use open_pencil_fig::index::{RecordFlags, RecordId};
use open_pencil_fig::model::{
    AssetRef, ComponentPropAssignment, ComponentPropDef, ComponentPropType, EffectType, GUID,
    NodeChange, PaintType,
};
use open_pencil_fig::{Document, Properties};

use crate::convert::is_component_set;

/// How a record came to be needed.
#[derive(Debug, Clone, Copy, PartialEq, Eq, Default)]
pub(super) enum Reached {
    #[default]
    Not,
    /// A container above content, read without its other layers.
    Container,
    /// A record needed with everything below it.
    Content,
}

/// The records needed so far. What one page needed stays needed for the next.
pub(super) struct Reach<'d> {
    document: &'d Document,
    published: Published<'d>,
    records: Vec<Reached>,
    /// Records whose variants, were they a component set, have been considered.
    sets: Vec<bool>,
}

/// The records a file publishes under a library key, each with its version, in record order.
struct Published<'d>(HashMap<&'d [u8], Vec<(&'d [u8], RecordId)>>);

impl<'d> Published<'d> {
    fn of(document: &'d Document) -> Self {
        let mut published: HashMap<_, Vec<_>> = HashMap::new();
        for (at, record) in document.index.records.iter_enumerated() {
            let text = |span: open_pencil_fig::kiwi::Span| &document.message[span.range()];
            if let Some(key) = record.key {
                let version = record.version.map(text).unwrap_or_default();
                published.entry(text(key)).or_default().push((version, at));
            }
        }
        Self(published)
    }

    /// The record an asset reference names (`createResourceResolver`): its exact version, else
    /// the one without a version, else the only version. Of records sharing one, the first.
    fn find(&self, asset: &AssetRef) -> Option<RecordId> {
        let records = self.0.get(asset.key.as_deref()?.as_bytes())?;
        let at = |wanted: &[u8]| {
            let found = records.iter().find(|(version, _)| *version == wanted);
            found.map(|(_, record)| *record)
        };
        let version = asset.version.as_deref().unwrap_or_default().as_bytes();
        if !version.is_empty() {
            return at(version);
        }
        at(b"").or_else(|| {
            let (first, record) = records.first()?;
            let only = records.iter().all(|(version, _)| version == first);
            only.then_some(*record)
        })
    }
}

impl<'d> Reach<'d> {
    pub(super) fn new(document: &'d Document) -> Self {
        let count = document.index.records.len();
        Self {
            document,
            published: Published::of(document),
            records: vec![Reached::Not; count],
            sets: vec![false; count],
        }
    }

    pub(super) fn of(&self, record: RecordId) -> Reached {
        self.records[usize::from(record)]
    }

    /// Adds what `roots` need, themselves included.
    pub(super) fn add(
        &mut self,
        roots: impl IntoIterator<Item = RecordId>,
    ) -> open_pencil_fig::Result<()> {
        let index = &self.document.index;
        let nothing = self.document.expand_nothing();
        let properties = self.document.properties(&nothing)?;
        let mut pending: Vec<RecordId> = roots.into_iter().collect();
        while let Some(record) = pending.pop() {
            // Figma keeps a deleted style's record for the layers that used it.
            if self.of(record) == Reached::Content
                || index.records[record]
                    .flags
                    .contains(RecordFlags::DELETED_STYLE)
            {
                continue;
            }
            self.records[usize::from(record)] = Reached::Content;
            self.contain(record);
            pending.extend(index.children(record));
            self.variants(record, &properties, &mut pending)?;
            if let Some(whole) = properties.prepared(record)? {
                self.named(&whole, &mut pending);
            }
        }
        Ok(())
    }

    /// Marks the containers above a record, up to one marked before.
    fn contain(&mut self, record: RecordId) {
        let index = &self.document.index;
        let mut above = index.find(index.records[record].parent);
        while let Some(at) = above.filter(|&at| self.of(at) == Reached::Not) {
            self.records[usize::from(at)] = Reached::Container;
            above = index.find(index.records[at].parent);
        }
    }

    /// A variant brings the other variants of its set, which switching an instance needs, but
    /// for a set on Figma's internal canvas: a library's copy, kept for the variants in use.
    fn variants(
        &mut self,
        record: RecordId,
        properties: &Properties<'_>,
        pending: &mut Vec<RecordId>,
    ) -> open_pencil_fig::Result<()> {
        let index = &self.document.index;
        let symbol = index.ids.symbol;
        if index.records[record].ty != symbol {
            return Ok(());
        }
        let Some(set) = index.find(index.records[record].parent) else {
            return Ok(());
        };
        if core::mem::replace(&mut self.sets[usize::from(set)], true) || self.is_internal(set)? {
            return Ok(());
        }
        if properties
            .prepared(set)?
            .is_some_and(|set| is_component_set(&set))
        {
            let children = index.children(set).iter().copied();
            pending.extend(children.filter(|&child| index.records[child].ty == symbol));
        }
        Ok(())
    }

    fn is_internal(&self, record: RecordId) -> open_pencil_fig::Result<bool> {
        let index = &self.document.index;
        let mut at = Some(record);
        while let Some(found) = at {
            if index.records[found].ty == index.ids.canvas {
                return Ok(self.document.record(found)?.internal_only() == Some(true));
            }
            at = index.find(index.records[found].parent);
        }
        Ok(false)
    }

    /// The records a record names, and those its overrides name, at every depth.
    fn named(&self, record: &NodeChange, found: &mut Vec<RecordId>) {
        self.components(record, found);
        self.styles_and_sources(record, found);
        let symbol = record.symbol_data();
        found.extend(self.guid(symbol.and_then(|symbol| symbol.symbol_id.as_ref())));
        found.extend(self.guid(record.overridden_symbol_id()));
        for nested in symbol
            .and_then(|symbol| symbol.symbol_overrides.as_ref())
            .into_iter()
            .flatten()
        {
            self.named(nested, found);
        }
    }

    fn guid(&self, guid: Option<&GUID>) -> Option<RecordId> {
        self.document.index.find_guid(guid?)
    }

    fn reference(&self, guid: Option<&GUID>, asset: Option<&AssetRef>) -> Option<RecordId> {
        match guid {
            Some(guid) => self.guid(Some(guid)),
            None => self.published.find(asset?),
        }
    }

    /// The components and slot content property values name, defaults and preferred choices no
    /// instance shows included, which later edits need.
    fn components(&self, record: &NodeChange, found: &mut Vec<RecordId>) {
        for definition in record.component_prop_defs().into_iter().flatten() {
            self.definition(definition, found);
        }
        for ComponentPropAssignment {
            value, var_value, ..
        } in record.component_prop_assignments().into_iter().flatten()
        {
            found.extend(self.guid(value.as_ref().and_then(|value| value.guid_value.as_ref())));
            let Some(value) = var_value.as_ref().and_then(|data| data.value.as_ref()) else {
                continue;
            };
            let symbol = value.symbol_id_value.as_ref();
            found.extend(self.guid(symbol.and_then(|symbol| symbol.guid.as_ref())));
            let slot = value.slot_content_id_value.as_ref();
            found.extend(self.guid(slot.and_then(|slot| slot.guid.as_ref())));
        }
    }

    fn definition(&self, definition: &ComponentPropDef, found: &mut Vec<RecordId>) {
        let swap = definition.r#type == Some(ComponentPropType::InstanceSwap);
        if !swap && definition.r#type != Some(ComponentPropType::Slot) {
            return;
        }
        if swap {
            let initial = definition.initial_value.as_ref();
            found.extend(self.guid(initial.and_then(|value| value.guid_value.as_ref())));
            let symbol = definition
                .var_value
                .as_ref()
                .and_then(|data| data.value.as_ref())
                .and_then(|value| value.symbol_id_value.as_ref());
            found.extend(self.guid(symbol.and_then(|symbol| symbol.guid.as_ref())));
        }
        let preferred = definition
            .preferred_values
            .as_ref()
            .and_then(|values| values.instance_swap_values.as_ref());
        for choice in preferred.into_iter().flatten() {
            found.extend(self.published.find(&AssetRef {
                key: choice.key.clone().filter(|key| !key.is_empty()),
                version: None,
            }));
        }
    }

    /// The styles, shaders, and pattern sources a record names, as do its text's ranges and its
    /// vector's regions.
    fn styles_and_sources(&self, record: &NodeChange, found: &mut Vec<RecordId>) {
        let ranges = record
            .text_data()
            .and_then(|text| text.style_override_table.as_ref());
        let regions = record
            .vector_data()
            .and_then(|vector| vector.style_override_table.as_ref());
        for styled in core::iter::once(record)
            .chain(ranges.into_iter().flatten())
            .chain(regions.into_iter().flatten())
        {
            for style in [
                styled.style_id_for_fill(),
                styled.style_id_for_stroke_fill(),
                styled.style_id_for_text(),
                styled.style_id_for_effect(),
                styled.style_id_for_grid(),
            ]
            .into_iter()
            .flatten()
            {
                found.extend(self.reference(style.guid.as_ref(), style.asset_ref.as_deref()));
            }
            let paints = [
                styled.fill_paints(),
                styled.stroke_paints(),
                styled.text_decoration_fill_paints(),
            ];
            let mut shaders = Vec::new();
            for paint in paints.into_iter().flatten().flatten() {
                match paint.r#type {
                    Some(PaintType::Pattern) => {
                        found.extend(self.guid(paint.source_node_id.as_ref()));
                    }
                    Some(PaintType::Custom) => shaders.push(paint.custom_effect_id.as_deref()),
                    _ => {}
                }
            }
            for effect in styled.effects().into_iter().flatten() {
                if effect.r#type == Some(EffectType::Custom) {
                    shaders.push(effect.custom_effect_id.as_deref());
                }
            }
            for shader in shaders.into_iter().flatten() {
                found.extend(self.reference(shader.guid.as_ref(), shader.asset_ref.as_deref()));
            }
        }
    }
}
