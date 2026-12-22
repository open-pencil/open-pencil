<script lang="ts">
import type { ClassValue } from 'tailwind-variants'
import type { VNode } from 'vue'

import type { ComponentUI } from '@/components/ui/types'
import type { PanelFieldGroupTheme } from '@/theme/panel/field/group'

export interface PanelFieldGroupProps {
  label?: string
  for?: string
  class?: ClassValue
  ui?: ComponentUI<PanelFieldGroupTheme>
}

export interface PanelFieldGroupSlots {
  default(): VNode[]
}
</script>

<script setup lang="ts">
import { usePanelFieldGroupUI } from './ui'

const { label, for: labelFor, class: className, ui } = defineProps<PanelFieldGroupProps>()
defineSlots<PanelFieldGroupSlots>()
const { styles } = usePanelFieldGroupUI({
  ui: () => ({ root: [ui?.root, className], label: ui?.label, container: ui?.container })
})
</script>

<template>
  <div data-slot="root" data-panel-field-group :class="styles.root">
    <label v-if="label" data-slot="label" :for="labelFor" :class="styles.label">
      {{ label }}
    </label>
    <div data-slot="container" :class="styles.container">
      <slot />
    </div>
  </div>
</template>
