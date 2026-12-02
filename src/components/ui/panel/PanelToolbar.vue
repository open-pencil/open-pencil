<script lang="ts">
import type { ClassValue } from 'tailwind-variants'

export interface PanelToolbarProps {
  /** What the buttons do together, for assistive technology. */
  label: string
  class?: ClassValue
}
</script>

<script setup lang="ts">
import { tv } from 'tailwind-variants'

import theme from '@/theme/panel/toolbar'

/** A strip of icon toggles on a field's background, as text formatting's bold and italic. */
const { label, class: className } = defineProps<PanelToolbarProps>()
const panelToolbar = tv(theme)
</script>

<template>
  <div role="toolbar" :aria-label="label" :class="panelToolbar({ class: className })">
    <slot />
  </div>
</template>
