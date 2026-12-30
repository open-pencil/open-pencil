<script setup lang="ts" generic="T extends string | number">
import { Primitive } from 'reka-ui'
import { twMerge } from 'tailwind-variants'
import { computed, normalizeClass, useSlots, useTemplateRef, type HTMLAttributes } from 'vue'

import { inputAdornment } from '@open-pencil/theme'

import type { ControlSize } from '@/theme/control'

import { useInputUI } from './input'

interface AppInputProps {
  density?: 'compact' | 'comfortable'
  class?: HTMLAttributes['class']
  ui?: { root?: string; input?: string; leading?: string; trailing?: string }
  id?: string
  type?: 'text' | 'password' | 'number' | 'search' | 'url' | 'email'
  placeholder?: string
  ariaLabel?: string
  readonly?: boolean
  disabled?: boolean
  autofocus?: boolean
  min?: number
  max?: number
  step?: number
  tone?: 'default' | 'panel'
  size?: ControlSize
  state?: 'idle' | 'mixed' | 'bound' | 'invalid'
}

const {
  density,
  class: className,
  ui,
  id,
  type = 'text',
  placeholder,
  ariaLabel,
  readonly,
  disabled,
  autofocus,
  min,
  max,
  step,
  tone,
  size,
  state
} = defineProps<AppInputProps>()

/** Numbers, addresses, and passwords read left to right in a mirrored interface too. */
const LEFT_TO_RIGHT_TYPES = new Set<AppInputProps['type']>(['number', 'url', 'email', 'password'])

/** The key code of a key an input method took. */
const COMPOSING_KEY_CODE = 229

defineOptions({ inheritAttrs: false })
const input = useTemplateRef<HTMLInputElement>('input')
defineExpose({
  focus: (options?: FocusOptions) => input.value?.focus(options),
  select: () => input.value?.select(),
  blur: () => input.value?.blur()
})
const slots = useSlots()
const { styles, variants } = useInputUI({
  variants: () => ({ tone, size, state, density })
})
/** A field of a panel's height, whose icon and text sit closer than a form's. */
const dense = computed(() => {
  const { density: inEffect, size: height } = variants.value
  return inEffect === 'compact' && (height === 'xs' || height === 'sm')
})
/** Read as the field renders, since Vue does not track which slots a computed saw filled. */
function inputClass() {
  return twMerge(
    styles.value.base,
    !slots.leading && !slots.trailing && normalizeClass(className),
    slots.leading && (dense.value ? 'ps-7' : 'ps-10'),
    slots.trailing && 'pe-10 [&::-webkit-search-cancel-button]:appearance-none',
    // An instance's own input classes come last, so they can override the adornment padding.
    ui?.input
  )
}

const modelValue = defineModel<T>({ required: true })
/** Enter that only confirms text an input method is composing is not the field's. */
function onEnter(event: KeyboardEvent) {
  // Safari sends that Enter once composing has ended, told apart by its key code alone.
  if (!event.isComposing && event.keyCode !== COMPOSING_KEY_CODE) emit('enter', event)
}

const emit = defineEmits<{
  change: []
  enter: [event: KeyboardEvent]
  focus: [event: FocusEvent]
  paste: [event: ClipboardEvent]
  copy: [event: ClipboardEvent]
  cut: [event: ClipboardEvent]
}>()
</script>

<template>
  <Primitive
    :as-child="!$slots.leading && !$slots.trailing"
    :class="
      $slots.leading || $slots.trailing ? [inputAdornment.root, className, ui?.root] : undefined
    "
  >
    <span
      v-if="$slots.leading"
      data-slot="leading"
      :class="[
        inputAdornment.leading,
        inputAdornment.leadingInset[dense ? 'panel' : 'form'],
        ui?.leading
      ]"
      ><slot name="leading"
    /></span>
    <input
      ref="input"
      v-bind="$attrs"
      :id="id"
      v-model="modelValue"
      :type="type"
      :dir="LEFT_TO_RIGHT_TYPES.has(type) ? 'ltr' : undefined"
      :placeholder="placeholder"
      :aria-label="ariaLabel"
      :readonly="readonly"
      :disabled="disabled"
      :autofocus="autofocus"
      :min="min"
      :max="max"
      :step="step"
      :class="inputClass()"
      @change="emit('change')"
      @keydown.enter="onEnter"
      @focus="emit('focus', $event)"
      @paste="emit('paste', $event)"
      @copy="emit('copy', $event)"
      @cut="emit('cut', $event)"
    />
    <span
      v-if="$slots.trailing"
      data-slot="trailing"
      :class="[inputAdornment.trailing, ui?.trailing]"
      ><slot name="trailing"
    /></span>
  </Primitive>
</template>
