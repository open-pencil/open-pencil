<script setup lang="ts">
import { SelectItem, SelectItemIndicator, SelectItemText } from 'reka-ui'
import { computed } from 'vue'

import { useMessages } from '@open-pencil/vue/i18n'

import { useSelectUI } from '@/components/ui/select/select'
import type { ComponentUI } from '@/components/ui/types'
import type theme from '@/theme/select/select'

interface AppSelectItemProps {
  value: string | number
  disabled?: boolean
  textValue?: string
  /**
   * Ticks a row that is not the select's value but a setting it shows alongside it, such as the
   * basis of a relative size under the sizing modes.
   */
  checked?: boolean
  ui?: Pick<ComponentUI<typeof theme>, 'item' | 'indicator'>
}

const { value, disabled, textValue, checked, ui } = defineProps<AppSelectItemProps>()

const styles = computed(() => useSelectUI(ui))
const common = useMessages('common')
</script>

<template>
  <SelectItem :value="value" :disabled="disabled" :text-value="textValue" :class="styles.item">
    <SelectItemIndicator :class="styles.indicator">
      <icon-lucide-check class="size-3" />
    </SelectItemIndicator>
    <span v-if="checked" :class="styles.indicator" aria-hidden="true">
      <icon-lucide-check class="size-3" />
    </span>
    <SelectItemText><slot /></SelectItemText>
    <span v-if="checked" class="sr-only">, {{ common.selected }}</span>
    <slot name="end" />
  </SelectItem>
</template>
