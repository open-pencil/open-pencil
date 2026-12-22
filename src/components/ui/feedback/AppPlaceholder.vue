<script setup lang="ts">
import { useSlots } from 'vue'

import type { ThemeVariants } from '@/components/ui/theming'
import type { ComponentUI } from '@/components/ui/types'
import type placeholderTheme from '@/theme/feedback/placeholder'

import { usePlaceholderUI } from './placeholder'

type PlaceholderVariants = ThemeVariants<typeof placeholderTheme>
type PlaceholderUI = ComponentUI<typeof placeholderTheme>

const {
  label,
  description,
  fill = true,
  size = 'panel',
  labelAs = 'p',
  ui
} = defineProps<{
  label: string
  /** A heading level when the placeholder stands for a whole page or view. */
  labelAs?: 'p' | 'h1' | 'h2' | 'h3'
  description?: string
  fill?: boolean
  size?: PlaceholderVariants['size']
  ui?: PlaceholderUI
}>()

const slots = useSlots()
const { styles } = usePlaceholderUI({
  variants: () => ({ fill, size }),
  ui: () => ({
    root: ui?.root,
    content: ui?.content,
    icon: ui?.icon,
    label: ui?.label,
    description: ui?.description,
    body: ui?.body,
    action: ui?.action
  })
})
</script>

<template>
  <div :class="styles.root" data-slot="placeholder">
    <div :class="styles.content" data-slot="placeholder-content">
      <div v-if="slots.icon" :class="styles.icon" data-slot="placeholder-icon" aria-hidden="true">
        <slot name="icon" />
      </div>
      <component :is="labelAs" :class="styles.label" data-slot="placeholder-label">
        {{ label }}
      </component>
      <p v-if="description" :class="styles.description" data-slot="placeholder-description">
        {{ description }}
      </p>
      <div v-if="slots.default" :class="styles.body" data-slot="placeholder-body">
        <slot />
      </div>
      <div v-if="slots.action" :class="styles.action" data-slot="placeholder-action">
        <slot name="action" />
      </div>
    </div>
  </div>
</template>
