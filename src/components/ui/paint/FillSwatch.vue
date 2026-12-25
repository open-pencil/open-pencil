<script lang="ts">
import type { VNode } from 'vue'

import type { Fill } from '@open-pencil/scene-graph'
import type { FillSwatchSlotProps } from '@open-pencil/vue/primitives/Fill'

import type { ComponentUI } from '@/components/ui/types'
import type theme from '@/theme/paint/fill-swatch'

export type FillSwatchUI = ComponentUI<typeof theme>

export interface FillSwatchProps {
  fill: Fill
  label?: string
  ui?: FillSwatchUI
}

export interface FillSwatchSlots {
  default?(props: FillSwatchSlotProps): VNode[]
}
</script>

<script setup lang="ts">
import { computed, normalizeClass, useAttrs } from 'vue'

import { FillSwatch as FillSwatchPrimitive } from '@open-pencil/vue/primitives/Fill'

import { useFillSwatchUI } from './fill-swatch'

const { fill, label, ui } = defineProps<FillSwatchProps>()
const attrs = useAttrs()
const { styles } = useFillSwatchUI({
  ui: () => ({ root: [ui?.root, normalizeClass(attrs.class)], preview: ui?.preview })
})
const forwardedAttrs = computed(() => {
  const { class: _class, ...rest } = attrs
  return rest
})
defineSlots<FillSwatchSlots>()
defineOptions({ inheritAttrs: false })
</script>

<template>
  <FillSwatchPrimitive
    v-slot="swatch"
    v-bind="forwardedAttrs"
    :fill="fill"
    :label="label"
    :class="styles.root"
  >
    <slot v-bind="swatch">
      <span :class="styles.preview" :style="{ background: swatch.background }" />
    </slot>
  </FillSwatchPrimitive>
</template>
