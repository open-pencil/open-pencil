<script setup lang="ts">
import { useFullscreen } from '@vueuse/core'
import { noop } from 'es-toolkit/function'
import { onDeactivated, onMounted, onUnmounted, ref, useTemplateRef, watch } from 'vue'

import { FlowScreen } from '@open-pencil/vue/canvas'
import { useMessages } from '@open-pencil/vue/i18n'
import { useOverlayOpen } from '@open-pencil/vue/lifecycle/overlays'

import { useEditorStore } from '@/app/editor/active-store'
import AppButton from '@/components/ui/button/AppButton.vue'

/**
 * A prototype played on its own, filling the screen, from the frame it was started on. Escape, or
 * leaving full screen, ends it.
 */
const store = useEditorStore()
const messages = useMessages('editor')
const root = useTemplateRef<HTMLElement>('root')

// The editor behind takes no keys while it shows.
useOverlayOpen(() => true)

const { isFullscreen, enter, exit } = useFullscreen(root)
let wasFullscreen = false
/** Whether it only fills the window, which has no way of its own to leave. */
const windowed = ref(false)
onMounted(() => {
  // A browser may refuse full screen; the prototype then fills the window.
  void enter()
    .catch(noop)
    .then(() => (windowed.value = !isFullscreen.value))
  root.value?.focus()
})
watch(isFullscreen, (full) => {
  if (full) wasFullscreen = true
  else if (wasFullscreen) store.stopFullScreenPreview()
})
function leave() {
  if (isFullscreen.value) exit().catch(noop)
  store.stopFullScreenPreview()
}
onUnmounted(leave)
onDeactivated(leave)
</script>

<template>
  <div
    v-if="store.state.fullScreenPreview"
    ref="root"
    tabindex="-1"
    dir="ltr"
    role="application"
    :aria-label="messages.previewing"
    data-test-id="full-screen-preview"
    class="fixed inset-0 z-50 bg-black outline-none"
  >
    <FlowScreen
      :start-id="store.state.fullScreenPreview.startId"
      :run="store.state.fullScreenPreview.run"
      @leave="leave"
    />
    <AppButton
      size="xs"
      variant="soft"
      :data-windowed="windowed || undefined"
      class="absolute top-4 inset-e-4 not-data-windowed:pointer-events-none not-data-windowed:not-focus-visible:opacity-0"
      @click="leave"
    >
      {{ messages.leaveFullScreen }}
    </AppButton>
  </div>
</template>
