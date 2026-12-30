<script setup lang="ts">
import { TabsList } from 'reka-ui'
import { normalizeClass, type HTMLAttributes } from 'vue'

import { useTabsUI } from './ui'

const {
  label,
  class: className,
  ui
} = defineProps<{ label: string; class?: HTMLAttributes['class']; ui?: { list?: string } }>()
const styles = useTabsUI(() => ({ list: [ui?.list, normalizeClass(className)] }))
</script>

<template>
  <TabsList :aria-label="label" data-slot="list" :class="styles.list">
    <slot />
  </TabsList>
</template>
