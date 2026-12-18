<script setup lang="ts">
import { tv } from 'tailwind-variants'
import { computed, normalizeClass, useTemplateRef, type HTMLAttributes } from 'vue'

import Tip from '@/components/ui/overlay/Tip.vue'
import theme from '@/theme/button/icon-button'
import type { ControlSize } from '@/theme/control'

const {
  class: className,
  active = false,
  disabled = false,
  label,
  menu = false,
  side = 'top',
  size = 'xs',
  toggle = false,
  type = 'button'
} = defineProps<{
  class?: HTMLAttributes['class']
  active?: boolean
  disabled?: boolean
  /** Accessible name and tooltip; every icon-only button needs one. */
  label: string
  /**
   * Opens a menu: a chevron follows the icon. Its slot is `menu-button`, so rows that square their
   * icon buttons leave it its width.
   */
  menu?: boolean
  side?: 'top' | 'bottom' | 'left' | 'right'
  size?: ControlSize
  /** A toggle button: `aria-pressed` says whether it is on, off included. */
  toggle?: boolean
  type?: 'button' | 'submit' | 'reset'
}>()

const button = useTemplateRef<HTMLButtonElement>('button')
defineExpose({
  focus: (options?: FocusOptions) => button.value?.focus(options),
  /** The button itself, for focus checks; the component's root is its tooltip's fragment. */
  element: button
})

defineOptions({ inheritAttrs: false })

const cls = computed(() =>
  tv(theme)({ size, menu, active, disabled, class: normalizeClass(className) })
)
</script>

<template>
  <Tip as-child :label="label" :side="side" :disabled="disabled">
    <button
      ref="button"
      v-bind="$attrs"
      :data-slot="menu ? 'menu-button' : 'icon-button'"
      :type="type"
      :disabled="disabled"
      :aria-label="label"
      :aria-pressed="active ? 'true' : toggle ? 'false' : undefined"
      :data-state="active ? 'on' : 'off'"
      :class="cls"
    >
      <slot />
      <icon-lucide-chevron-down v-if="menu" class="size-3 shrink-0" />
    </button>
  </Tip>
</template>
