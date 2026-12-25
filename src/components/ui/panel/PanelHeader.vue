<script lang="ts">
import type { ClassValue } from 'tailwind-variants'
import type { VNode } from 'vue'

import type { ComponentUI } from '@/components/ui/types'
import type { PanelHeaderTheme } from '@/theme/panel/header'

export interface PanelHeaderProps {
  component?: boolean
  class?: ClassValue
  ui?: ComponentUI<PanelHeaderTheme>
}

export interface PanelHeaderSlots {
  icon?(): VNode[]
  default(): VNode[]
  actions?(): VNode[]
}
</script>

<script setup lang="ts">
import { usePanelHeaderUI } from './ui'

const { component = false, class: className, ui } = defineProps<PanelHeaderProps>()
const slots = defineSlots<PanelHeaderSlots>()
const { styles } = usePanelHeaderUI({
  variants: () => ({ component }),
  ui: () => ({
    root: [ui?.root, className],
    icon: ui?.icon,
    title: ui?.title,
    actions: ui?.actions
  })
})
</script>

<template>
  <header data-slot="root" :data-component="component ? '' : undefined" :class="styles.root">
    <div data-slot="icon" :class="styles.icon">
      <slot name="icon" />
    </div>
    <div data-slot="title" :class="styles.title">
      <slot />
    </div>
    <div v-if="slots.actions" data-slot="actions" :class="styles.actions">
      <slot name="actions" />
    </div>
  </header>
</template>
