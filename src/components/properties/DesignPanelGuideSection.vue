<script setup lang="ts">
import { ref } from 'vue'

import { resolveEditorProfile } from '@open-pencil/core'
import { guideOwnersOnPage, type CanvasGuide } from '@open-pencil/scene-graph/guides'
import { useMessages } from '@open-pencil/vue/i18n'
import { useSceneComputed } from '@open-pencil/vue/internal/scene-computed'

import { useEditorStore } from '@/app/editor/active-store'
import NumberField from '@/components/inputs/NumberField.vue'
import PanelSection from '@/components/ui/panel/PanelSection.vue'
import AppSelect from '@/components/ui/select/AppSelect.vue'

const store = useEditorStore()
const panels = useMessages('panels')
const draft = ref<number>()

function canEditGuides() {
  return (
    store.state.selectedIds.size === 0 &&
    store.state.showGuides !== false &&
    resolveEditorProfile(store.state).layerEdits === 'all'
  )
}

// A copied frame keeps its guides' ids. Use the owner as well, even for coincident guides.
function guideKey(ownerId: string, guide: CanvasGuide) {
  return JSON.stringify([ownerId, guide.id, guide.axis])
}

const choices = useSceneComputed(() => {
  if (!canEditGuides()) return []
  const owners = guideOwnersOnPage(store.graph, store.state.currentPageId)
  return owners.flatMap((owner, i) =>
    owner.guides.map((guide, j) => ({
      value: guideKey(owner.id, guide),
      label: `${i + 1}.${j + 1} · ${guide.axis.toUpperCase()} ${guide.position} px · ${owner.name}`,
      ownerId: owner.id,
      guideId: guide.id
    }))
  )
})

function choose(value: string) {
  if (!canEditGuides()) return
  const chosen = choices.value.find((item) => item.value === value)
  if (!chosen) return
  const { ownerId, guideId } = chosen
  const owner = store.graph.getNode(ownerId)
  if (!owner || store.graph.pageOf(ownerId) !== store.state.currentPageId) return
  if (!owner.guides.some((item) => guideKey(ownerId, item) === value)) return
  draft.value = undefined
  store.setSelectedGuide({ ownerId, guideId })
}

const current = useSceneComputed(() => {
  const { selected } = store.state.guides
  if (!selected || !canEditGuides()) return
  const owner = store.graph.getNode(selected.ownerId)
  if (!owner || store.graph.pageOf(owner.id) !== store.state.currentPageId) return
  const guide = owner.guides.find((item) => item.id === selected.guideId)
  if (!guide) return

  const x = guide.axis === 'x'
  const t = panels.value
  const edge = x ? t.constraintLeft : t.constraintTop
  const origin = owner.type === 'CANVAS' ? `${owner.name} (0, 0)` : `${edge} · ${owner.name}`
  const label = `${t.layoutGrids} · ${origin}`
  return {
    key: guideKey(owner.id, guide),
    position: guide.position,
    axis: x ? 'X' : 'Y',
    label,
    fieldLabel: `${x ? t.xAxis : t.yAxis} · ${label} (px)`,
    // Blur can run on the old field before Vue renders the new selection.
    // Keep the owner and guide this field was built for; a remote move wins.
    events: {
      commit(position: number, previous: number) {
        draft.value = undefined
        if (store.state.guides.selected !== selected || !canEditGuides()) return
        if (store.graph.pageOf(selected.ownerId) !== store.state.currentPageId) return
        const live = store.graph
          .getNode(selected.ownerId)
          ?.guides.find((item) => item.id === selected.guideId)
        if (live?.axis === guide.axis && live.position === previous)
          store.moveGuide(selected.ownerId, selected.guideId, position)
      }
    }
  }
})
</script>

<template>
  <PanelSection v-if="choices.length" :label="current?.label ?? panels.layoutGrids">
    <AppSelect
      :model-value="current?.key ?? ''"
      :label="panels.layoutGrids"
      :placeholder="panels.none"
      :options="choices"
      @update:model-value="choose"
    >
      <template #option="{ option }">
        <span class="block max-w-[min(22rem,65vw)] truncate">{{ option.label }}</span>
      </template>
    </AppSelect>
    <NumberField
      v-if="current"
      :key="current.key"
      :icon="current.axis"
      :aria-label="current.fieldLabel"
      suffix="px"
      :units="['px']"
      :model-value="draft ?? current.position"
      @update:model-value="draft = $event"
      @cancel="draft = undefined"
      v-on="current.events"
    />
  </PanelSection>
</template>
