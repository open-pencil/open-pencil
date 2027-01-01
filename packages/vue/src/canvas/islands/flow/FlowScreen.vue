<script setup lang="ts">
import { useElementSize } from '@vueuse/core'
import { computed, ref, useTemplateRef } from 'vue'

import type { LiveRun } from '@open-pencil/core'

import { useIslandTokens } from '#vue/canvas/islands/tokens'
import { useEditor } from '#vue/editor/context'

import FlowStage from './FlowStage.vue'

/**
 * A prototype playing on its own in the whole of its container. A screen wider than it is made to
 * fit, and one taller scrolls, unless the screen scrolls its own layers, which is shown whole.
 */
const { startId, run } = defineProps<{
  startId: string
  run: LiveRun
}>()
const emit = defineEmits<{
  /** Escape, with nothing on the screen to close first. */
  leave: []
}>()

const editor = useEditor()
const root = useTemplateRef<HTMLElement>('root')
const scroller = useTemplateRef<HTMLElement>('scroller')
const { width, height } = useElementSize(root)
const tokens = useIslandTokens(computed(() => true))

const screenId = ref(startId)
const scale = computed(() => {
  void editor.state.sceneVersion
  const screen = editor.graph.getNode(screenId.value)
  if (!screen || width.value === 0 || height.value === 0) return 1
  const across = width.value / Math.max(screen.width, 1)
  const down = screen.scrollDirection === 'NONE' ? 1 : height.value / Math.max(screen.height, 1)
  return Math.min(1, across, down)
})
/** The container in the design's pixels, which everything inside is laid out in. */
const viewport = computed(() => ({
  width: width.value / scale.value,
  height: height.value / scale.value
}))
</script>

<template>
  <div ref="root" class="relative size-full overflow-hidden" data-test-id="flow-screen">
    <div
      ref="scroller"
      data-screen-scroller
      class="flex origin-top-left overflow-auto overscroll-contain"
      :style="{
        width: `${viewport.width}px`,
        height: `${viewport.height}px`,
        scrollbarWidth: 'none',
        transform: scale < 1 ? `scale(${scale})` : undefined
      }"
    >
      <FlowStage
        class="relative m-auto shrink-0"
        :start-id="startId"
        :run="run"
        :tokens="tokens"
        :viewport="viewport"
        :scroller="scroller"
        clips
        @screen="screenId = $event"
        @leave="emit('leave')"
      />
    </div>
  </div>
</template>
