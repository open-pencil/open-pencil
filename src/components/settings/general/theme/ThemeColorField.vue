<script setup lang="ts">
import { tv } from 'tailwind-variants'
import { computed } from 'vue'

import { colorToHex, parseColor } from '@open-pencil/scene-graph/color'
import type { Color } from '@open-pencil/scene-graph/primitives'
import { provideColorSpace } from '@open-pencil/vue/controls/color-model'
import type { PickerCancelCause } from '@open-pencil/vue/primitives/ColorPicker'

import ColorPicker from '@/components/ColorPicker/ColorPicker.vue'
import theme from '@/theme/settings/theme/color-field'

/** A color a theme picks, as a swatch and its hex that open a color picker. */
const {
  label,
  value,
  compact = false,
  modified = false
} = defineProps<{
  label: string
  /** The color as CSS. */
  value: string
  /** A label beside the field rather than above it, as in a long list of colors. */
  compact?: boolean
  /** Set by the theme rather than derived: marked with a dot. */
  modified?: boolean
}>()
const emit = defineEmits<{
  update: [value: string]
  openChange: [open: boolean]
  commit: []
  cancel: [cause: PickerCancelCause]
}>()

// A theme's colors are interface colors, sRGB whatever profile the open document has.
provideColorSpace('srgb')
const styles = computed(() => tv(theme)({ compact }))
const color = computed(() => parseColor(value))
const hex = computed(() => colorToHex(color.value))

function update(next: Color): void {
  emit('update', colorToHex(next).toLowerCase())
}
</script>

<template>
  <div :class="styles.root()">
    <span :class="styles.label()">{{ label }}</span>
    <ColorPicker
      :color="color"
      :eyedropper="false"
      escape-reverts
      @update="update"
      @open-change="emit('openChange', $event)"
      @commit="emit('commit')"
      @cancel="emit('cancel', $event)"
    >
      <template #trigger>
        <button type="button" :aria-label="label" :class="styles.trigger()">
          <span :class="styles.swatch()" :style="{ background: value }" />
          <span :class="styles.value()">{{ hex }}</span>
          <span v-if="modified" :class="styles.modified()" />
        </button>
      </template>
    </ColorPicker>
  </div>
</template>
