<script lang="ts">
import type { ClassValue } from 'tailwind-variants'
import type { VNode } from 'vue'

import type { ComponentUI } from '@/components/ui/types'
import type theme from '@/theme/panel/item-row'

export type PanelItemRowUI = ComponentUI<typeof theme>

export interface PanelItemRowProps {
  class?: ClassValue
  ui?: PanelItemRowUI
}

export interface PanelItemRowSlots {
  default(): VNode[]
  rail?(props: { removeClass: string }): VNode[]
  details?(): VNode[]
}
</script>

<script setup lang="ts">
import { usePanelItemRowUI } from './ui'

const { class: className, ui } = defineProps<PanelItemRowProps>()
defineSlots<PanelItemRowSlots>()
const { styles } = usePanelItemRowUI({
  ui: () => ({
    root: [ui?.root, className],
    content: ui?.content,
    rail: ui?.rail,
    remove: ui?.remove,
    details: ui?.details
  })
})
</script>

<template>
  <div data-slot="item-row" :class="styles.root">
    <div :class="styles.content" data-slot="content">
      <slot />
    </div>
    <div v-if="$slots.rail" :class="styles.rail" data-slot="rail">
      <slot name="rail" :remove-class="styles.remove" />
    </div>
    <div v-if="$slots.details" :class="styles.details" data-slot="details">
      <slot name="details" />
    </div>
  </div>
</template>
