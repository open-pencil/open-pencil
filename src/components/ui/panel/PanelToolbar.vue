<script lang="ts">
import type { ClassValue } from 'tailwind-variants'

export interface PanelToolbarProps {
  /** What the buttons do together, for assistive technology. */
  label: string
  class?: ClassValue
}
</script>

<script setup lang="ts">
import { usePanelToolbarUI } from './ui'

/** A strip of icon toggles on a field's background, as text formatting's bold and italic. */
const { label, class: className } = defineProps<PanelToolbarProps>()
const { styles } = usePanelToolbarUI({ variants: () => ({}), ui: () => ({ base: className }) })
</script>

<template>
  <div role="toolbar" :aria-label="label" :class="styles.base">
    <slot />
  </div>
</template>
