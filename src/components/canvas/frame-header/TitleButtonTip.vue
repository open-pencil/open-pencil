<script setup lang="ts">
import { autoUpdate, flip, offset, shift, useFloating } from '@floating-ui/vue'
import { useTimeoutFn } from '@vueuse/core'
import { computed, ref, shallowRef, watch } from 'vue'

import type { PlacedTitleButton } from '@open-pencil/core/canvas'

import { useTooltipUI } from '@/components/ui/overlay/tooltip'
import { motionStyles } from '@/theme/motion/styles'

/** Names the title button under the pointer, after a moment, as a button's tooltip does. */
const { button, label, canvas } = defineProps<{
  button: PlacedTitleButton | null
  label: string
  canvas: HTMLElement | null
}>()

const TOOLTIP_OPEN_DELAY_MS = 400
const cls = useTooltipUI({ content: motionStyles.popup })

const reference = computed(() => {
  const current = button
  const element = canvas
  if (!current || !element) return null
  return {
    getBoundingClientRect() {
      const bounds = element.getBoundingClientRect()
      const { rect } = current
      return new DOMRect(bounds.left + rect.x, bounds.top + rect.y, rect.width, rect.height)
    }
  }
})

const content = shallowRef<HTMLElement>()
const open = ref(false)
const { floatingStyles } = useFloating(reference, content, {
  open,
  placement: 'top',
  strategy: 'fixed',
  transform: false,
  middleware: [offset(4), flip({ padding: 8 }), shift({ padding: 8 })],
  whileElementsMounted: autoUpdate
})
const { start, stop } = useTimeoutFn(() => (open.value = true), TOOLTIP_OPEN_DELAY_MS, {
  immediate: false
})
watch(
  () => button && `${button.nodeId}:${button.button}`,
  (key) => {
    stop()
    open.value = false
    if (key) start()
  }
)
</script>

<template>
  <Teleport to="body">
    <div
      v-if="open && reference"
      ref="content"
      role="tooltip"
      :class="cls.content"
      :style="floatingStyles"
    >
      {{ label }}
    </div>
  </Teleport>
</template>
