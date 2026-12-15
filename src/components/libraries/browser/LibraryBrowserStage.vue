<script setup lang="ts">
import { useResizeObserver } from '@vueuse/core'
import { shallowRef, useTemplateRef, watch } from 'vue'

import type { SceneNode } from '@open-pencil/scene-graph'
import { getAxisAlignedWorldBounds } from '@open-pencil/scene-graph/coordinate'

import { ensureGraphFonts } from '@/app/editor/fonts'
import type { VariantMatrix } from '@/app/libraries'

import LibraryBrowserCanvas from './LibraryBrowserCanvas.vue'
import LibraryBrowserVariants from './LibraryBrowserVariants.vue'
import type { LibraryBrowserStage, LibraryPlayground } from './useLibraryBrowser'

/** The playground shows a component at most twice its size, with room around it. */
const PLAYGROUND_ZOOM = 2
const PLAYGROUND_INSETS = { left: 40, right: 40, top: 40, bottom: 40 }

/** The selected component as it is now, or all its variants laid out by their properties. */
const { playground, stage, matrix, variants } = defineProps<{
  playground: LibraryPlayground
  stage: LibraryBrowserStage
  matrix: VariantMatrix | null
  variants: SceneNode[]
}>()
const emit = defineEmits<{ chooseVariant: [variant: SceneNode] }>()

const playgroundCanvas =
  useTemplateRef<InstanceType<typeof LibraryBrowserCanvas>>('playgroundCanvas')
const canvasReady = shallowRef(false)
// Another component, or a switch back from the variants, mounts a canvas that starts again.
watch([() => playground.key, () => stage], () => (canvasReady.value = false))

/** Frames the playground's instance in the middle of the canvas, as large as it fits. */
function framePlayground() {
  const { editor, preview } = playground
  const node = preview.graph.getNode(preview.instanceId)
  if (!canvasReady.value || !node) return
  const bounds = getAxisAlignedWorldBounds(node, preview.graph)
  editor.zoomToBounds(bounds.x, bounds.y, bounds.x + bounds.width, bounds.y + bounds.height, {
    insets: PLAYGROUND_INSETS,
    maxZoom: PLAYGROUND_ZOOM
  })
}

// Each change draws the instance again: a value tried, another variant, or another component.
watch(
  () => [canvasReady.value, playground, playground.editor.state.sceneVersion] as const,
  async ([ready, { editor, preview }]) => {
    if (!ready) return
    // Text from a library this document has not used yet needs its faces before it draws.
    await ensureGraphFonts(preview.graph, [preview.instanceId], editor.renderer, { hide: false })
    framePlayground()
  }
)
useResizeObserver(() => playgroundCanvas.value?.$el, framePlayground)
</script>

<template>
  <LibraryBrowserCanvas
    v-if="stage === 'playground' || variants.length === 0"
    ref="playgroundCanvas"
    :key="playground.key"
    data-test-id="library-browser-playground"
    role="img"
    :aria-label="playground.root.name"
    class="relative flex-1"
    :editor="playground.editor"
    @ready="canvasReady = true"
  />
  <LibraryBrowserVariants
    v-else
    :playground="playground"
    :matrix="matrix"
    :variants="variants"
    @choose-variant="emit('chooseVariant', $event)"
  />
</template>
