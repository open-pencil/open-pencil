<script setup lang="ts" generic="T extends string | number">
import {
  SelectGroup,
  SelectLabel,
  SelectRoot,
  SelectSeparator,
  SelectTrigger,
  SelectValue
} from 'reka-ui'
import { computed, ref, watch, type VNode } from 'vue'

import { useRetainedPopup } from '@open-pencil/vue/lifecycle/retention'

import AppSelectContent from '@/components/ui/select/AppSelectContent.vue'
import AppSelectItem from '@/components/ui/select/AppSelectItem.vue'
import type {
  AppSelectGroup,
  AppSelectOption,
  SelectPlacement,
  SelectUI
} from '@/components/ui/select/select'
import type { ComponentUI } from '@/components/ui/types'
import type { ControlSize } from '@/theme/control'
import type { AppSelectTheme } from '@/theme/select/app'

import { useAppSelectUI } from './ui'

interface AppSelectProps<TValue extends string | number> {
  label?: string
  /** A flat list; pass `groups` instead to divide it. */
  options?: AppSelectOption<TValue>[]
  groups?: AppSelectGroup<TValue>[]
  /** Shown when the value matches no option, such as a size that fits no preset. */
  placeholder?: string
  /** Shown in the trigger instead of the chosen option, such as a summary of what it sets. */
  displayLabel?: string
  /**
   * Defaults to `over` when the built-in trigger shows a chosen option, and to `below` for a
   * `trigger` slot or a value outside the options: there is no row to line up with the trigger.
   */
  placement?: SelectPlacement
  /** The height on the control scale; the design panel's dense `xs` unless a form asks. */
  size?: ControlSize
  /** The field's parts, and the list's and items', which the select hands to them. */
  ui?: ComponentUI<AppSelectTheme> & Omit<SelectUI, keyof AppSelectTheme['slots']>
}

defineOptions({ inheritAttrs: false })

const { options, groups, label, placeholder, displayLabel, placement, size, ui } =
  defineProps<AppSelectProps<T>>()
const modelValue = defineModel<T>({ required: true })
const slots = defineSlots<{
  trigger?(): VNode[]
  leading?(): VNode[]
  option?(props: { option: AppSelectOption<T> }): VNode[]
  'option-end'?(props: { option: AppSelectOption<T> }): VNode[]
  footer?(props: { close: () => void }): VNode[]
}>()
const { styles } = useAppSelectUI({
  variants: () => ({ size }),
  ui: () => ({
    trigger: ui?.trigger,
    value: ui?.value,
    chevron: ui?.chevron,
    separator: ui?.separator,
    label: ui?.label
  })
})
const { open: popupOpen, portalActive } = useRetainedPopup()

const optionGroups = computed<AppSelectGroup<T>[]>(() => groups ?? [{ options: options ?? [] }])
const selectedLabel = computed(
  () =>
    optionGroups.value
      .flatMap((group) => group.options)
      .find((option) => option.value === modelValue.value)?.label
)
const livePlacement = computed(
  () => placement ?? (slots.trigger || selectedLabel.value === undefined ? 'below' : 'over')
)
/**
 * The menu keeps the placement it opened with: choosing the first option on a placeholder would
 * switch it while the menu closes, and Reka then skips restoring what it hid from assistive tech.
 */
const contentPlacement = ref(livePlacement.value)
watch(
  popupOpen,
  (open) => {
    if (open) contentPlacement.value = livePlacement.value
  },
  { flush: 'sync' }
)
const contentUI = computed(() => ({
  content: ui?.content,
  viewport: ui?.viewport,
  scrollButton: ui?.scrollButton
}))
const itemUI = computed(() => ({ item: ui?.item, indicator: ui?.indicator }))

function closePopup(): void {
  popupOpen.value = false
}
</script>

<template>
  <SelectRoot v-model="modelValue" v-model:open="popupOpen">
    <SelectTrigger v-if="$slots.trigger" as-child :aria-label="label" v-bind="$attrs">
      <slot name="trigger" />
    </SelectTrigger>
    <SelectTrigger v-else :aria-label="label" v-bind="$attrs" :class="styles.trigger">
      <!-- An icon before the chosen option, such as the glyph its menu row shows. -->
      <slot name="leading" />
      <SelectValue :placeholder="placeholder" :class="styles.value">
        {{ displayLabel ?? selectedLabel ?? placeholder }}
      </SelectValue>
      <icon-lucide-chevron-down :class="styles.chevron" />
    </SelectTrigger>
    <AppSelectContent v-if="portalActive" :placement="contentPlacement" :ui="contentUI">
      <template v-for="(group, index) in optionGroups" :key="index">
        <SelectSeparator v-if="index > 0" :class="styles.separator" />
        <SelectGroup>
          <SelectLabel v-if="group.label" :class="styles.label">
            {{ group.label }}
          </SelectLabel>
          <AppSelectItem
            v-for="option in group.options"
            :key="String(option.value)"
            :value="option.value"
            :disabled="option.disabled"
            :ui="itemUI"
          >
            <slot name="option" :option="option">{{ option.label }}</slot>
            <template #end><slot name="option-end" :option="option" /></template>
          </AppSelectItem>
        </SelectGroup>
      </template>
      <!-- An action below the options, such as opening where they are managed; `close` shuts the menu. -->
      <template v-if="$slots.footer">
        <SelectSeparator :class="styles.separator" />
        <slot name="footer" :close="closePopup" />
      </template>
    </AppSelectContent>
  </SelectRoot>
</template>
