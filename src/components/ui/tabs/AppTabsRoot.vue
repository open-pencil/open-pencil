<script setup lang="ts">
import { TabsRoot } from 'reka-ui'
import { normalizeClass, type HTMLAttributes } from 'vue'

import { useTabsUI } from './ui'

const {
  orientation = 'horizontal',
  activationMode = 'automatic',
  class: className,
  ui
} = defineProps<{
  class?: HTMLAttributes['class']
  orientation?: 'horizontal' | 'vertical'
  activationMode?: 'automatic' | 'manual'
  ui?: { root?: string }
}>()
const modelValue = defineModel<string>({ required: true })
const styles = useTabsUI(() => ({ root: [ui?.root, normalizeClass(className)] }))

function update(value: string | number) {
  if (typeof value === 'string') modelValue.value = value
}
</script>

<template>
  <TabsRoot
    :model-value="modelValue"
    :orientation="orientation"
    :activation-mode="activationMode"
    data-slot="root"
    :class="styles.root"
    @update:model-value="update"
  >
    <slot />
  </TabsRoot>
</template>
