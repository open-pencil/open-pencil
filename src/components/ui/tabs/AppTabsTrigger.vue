<script setup lang="ts">
import { TabsTrigger } from 'reka-ui'
import { normalizeClass, type HTMLAttributes } from 'vue'

import { useTabsUI } from './ui'

const {
  value,
  disabled,
  class: className,
  ui
} = defineProps<{
  class?: HTMLAttributes['class']
  value: string
  disabled?: boolean
  ui?: { trigger?: string; icon?: string; label?: string; trailing?: string }
}>()
const styles = useTabsUI(() => ({
  trigger: [ui?.trigger, normalizeClass(className)],
  icon: ui?.icon,
  label: ui?.label,
  trailing: ui?.trailing
}))
</script>

<template>
  <TabsTrigger :value="value" :disabled="disabled" data-slot="trigger" :class="styles.trigger">
    <span v-if="$slots.leading" data-slot="leading" :class="styles.icon"
      ><slot name="leading"
    /></span>
    <span data-slot="label" :class="styles.label"><slot /></span>
    <span v-if="$slots.trailing" data-slot="trailing" :class="styles.trailing"
      ><slot name="trailing"
    /></span>
  </TabsTrigger>
</template>
