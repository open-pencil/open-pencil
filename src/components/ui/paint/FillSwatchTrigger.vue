<script setup lang="ts">
import { normalizeClass, useAttrs } from 'vue'

import type { Fill } from '@open-pencil/scene-graph'

import FillSwatch from '@/components/ui/paint/FillSwatch.vue'

import { useFillSwatchTriggerUI } from './swatch-trigger'

const {
  fill,
  label,
  size = 'sm',
  disabled = false,
  background,
  ui
} = defineProps<{
  fill: Fill
  label: string
  size?: 'sm' | 'md'
  disabled?: boolean
  background?: string
  ui?: { root?: string; swatch?: string; preview?: string }
}>()
defineOptions({ inheritAttrs: false })
const attrs = useAttrs()
function forwardedAttrs() {
  const { class: _class, ...rest } = attrs
  return rest
}
const { styles } = useFillSwatchTriggerUI({
  variants: () => ({ size }),
  ui: () => ({
    root: [ui?.root, normalizeClass(attrs.class)],
    swatch: ui?.swatch,
    preview: ui?.preview
  })
})
</script>

<template>
  <button
    v-bind="forwardedAttrs()"
    type="button"
    :aria-label="label"
    :disabled="disabled"
    data-slot="swatch-trigger"
    :class="styles.root"
  >
    <FillSwatch v-slot="swatch" :fill="fill" :class="styles.swatch">
      <span :class="styles.preview" :style="{ background: background ?? swatch.background }" />
    </FillSwatch>
  </button>
</template>
