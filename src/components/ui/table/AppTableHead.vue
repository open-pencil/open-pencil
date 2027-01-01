<script setup lang="ts">
import { normalizeClass, type HTMLAttributes } from 'vue'

import { useTableUI } from './ui'

/** A column's header; `labelHidden` keeps it for assistive technology only, as for row actions. */
const {
  colspan,
  labelHidden = false,
  class: className,
  ui
} = defineProps<{
  colspan?: number
  labelHidden?: boolean
  class?: HTMLAttributes['class']
  ui?: { head?: string }
}>()
const cls = useTableUI(() => ({ head: [ui?.head, normalizeClass(className)] }))
</script>

<template>
  <th data-slot="table-head" scope="col" :colspan="colspan" :class="cls.head">
    <span :class="{ 'sr-only': labelHidden }"><slot /></span>
  </th>
</template>
