<script lang="ts">
import type { ClassValue } from 'tailwind-variants'

import type { PropertyGridRootSlots } from '@open-pencil/vue/primitives/PropertyGrid'

export interface PanelGridProps {
  columns?: 1 | 2 | 3
  distribution?: 'equal' | 'wide-first'
  class?: ClassValue
}

export type PanelGridSlots = PropertyGridRootSlots
</script>

<script setup lang="ts">
import { PropertyGridRoot } from '@open-pencil/vue/primitives/PropertyGrid'

import { usePanelGridUI } from './ui'

const { columns, distribution, class: className } = defineProps<PanelGridProps>()
defineSlots<PanelGridSlots>()
const { styles, variants } = usePanelGridUI({
  variants: () => ({ columns, distribution }),
  ui: () => ({ base: className })
})
</script>

<template>
  <PropertyGridRoot
    :columns="variants.columns"
    :distribution="variants.distribution"
    :class="styles.base"
  >
    <slot />
    <template v-if="$slots.actions" #actions>
      <slot name="actions" />
    </template>
  </PropertyGridRoot>
</template>
