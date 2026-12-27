<script setup lang="ts">
import type { SceneNode } from '@open-pencil/scene-graph'
import { readCodeComponent, readCodeSource } from '@open-pencil/scene-graph/code-components'
import { inspectedFrame } from '@open-pencil/scene-graph/generated'
import { useMessages } from '@open-pencil/vue/i18n'
import { useSceneComputed } from '@open-pencil/vue/internal/scene-computed'

import { useEditorStore } from '@/app/editor/active-store'
import { sceneNodeIcon } from '@/components/icons'
import PanelHeader from '@/components/ui/panel/PanelHeader.vue'
import PanelSection from '@/components/ui/panel/PanelSection.vue'

/**
 * A layer a code component rendered, as the Design panel shows it: what rendered it and where
 * its source is. Nothing here changes it, since the next render of its component would replace
 * the change, and its code is the Code panel's to show.
 */
const { node } = defineProps<{ node: SceneNode }>()

const store = useEditorStore()
const code = useMessages('code')

/** The component that rendered the layer, with the line of its file the layer's element is on. */
const origin = useSceneComputed(() => {
  const frame = inspectedFrame(store.graph, node)
  const component = frame && readCodeComponent(frame)
  if (!component) return null
  const line = readCodeSource(node)?.line
  return line === undefined ? component.filename : `${component.filename}:${line}`
})
</script>

<template>
  <div data-test-id="design-panel-rendered" class="flex-1 overflow-x-hidden overflow-y-auto pb-4">
    <PanelHeader>
      <template #icon>
        <component :is="sceneNodeIcon(node)" class="size-3.5" aria-hidden="true" />
      </template>
      <span role="heading" aria-level="2" class="min-w-0 truncate">{{ node.name }}</span>
    </PanelHeader>
    <PanelSection
      v-if="origin"
      :label="code.renderedBy({ component: origin })"
      :ui="{ title: 'text-component' }"
      data-test-id="rendered-layer-origin"
    >
      <p class="text-2xs leading-snug text-muted">{{ code.renderedHint }}</p>
    </PanelSection>
  </div>
</template>
