<script lang="ts">
import type { VNode } from 'vue'

import type { ComponentUI } from '@/components/ui/types'
import type { SegmentedControlTheme } from '@/theme/select/segmented-control'

export interface SegmentedControlOption<T extends string = string> {
  value: T
  label: string
  disabled?: boolean
}

export type SegmentedControlUI = ComponentUI<SegmentedControlTheme>

export interface SegmentedControlProps<T extends string = string> {
  options: SegmentedControlOption<T>[]
  label?: string
  /** Shows each option's label on hover and keyboard focus, for options drawn as icons alone. */
  tooltips?: boolean
  size?: keyof SegmentedControlTheme['variants']['size']
  ui?: SegmentedControlUI
}

export interface SegmentedControlSlots<T extends string = string> {
  option?(props: { option: SegmentedControlOption<T>; selected: boolean }): VNode[]
}
</script>

<script setup lang="ts" generic="T extends string">
import { tv } from 'tailwind-variants'
import { computed } from 'vue'

import {
  SegmentedControlItem,
  SegmentedControlRoot
} from '@open-pencil/vue/primitives/SegmentedControl'

import Tip from '@/components/ui/overlay/Tip.vue'
import theme from '@/theme/select/segmented-control'

const {
  options,
  label,
  tooltips = false,
  size = 'sm',
  ui
} = defineProps<SegmentedControlProps<T>>()
defineSlots<SegmentedControlSlots<T>>()
const modelValue = defineModel<T>({ required: true })
const emit = defineEmits<{ change: [value: T] }>()

const styles = computed(() => tv(theme)({ size }))

function select(value: string | string[] | undefined) {
  const option = options.find((candidate) => candidate.value === value)
  if (!option) return
  modelValue.value = option.value
  emit('change', option.value)
}
</script>

<template>
  <SegmentedControlRoot
    :model-value="modelValue"
    :aria-label="label"
    :class="styles.root({ class: ui?.root })"
    @update:model-value="select"
  >
    <Tip v-for="option in options" :key="option.value" :label="option.label" :disabled="!tooltips">
      <SegmentedControlItem
        v-slot="{ selected }"
        :value="option.value"
        :aria-label="option.label"
        :disabled="option.disabled"
        :class="styles.item({ class: ui?.item })"
      >
        <slot name="option" :option="option" :selected="selected">
          <span class="truncate">{{ option.label }}</span>
        </slot>
      </SegmentedControlItem>
    </Tip>
  </SegmentedControlRoot>
</template>
