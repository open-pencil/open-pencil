<script setup lang="ts">
import { normalizeClass, type HTMLAttributes } from 'vue'

import { useTableUI } from './ui'

const { class: className, ui } = defineProps<{
  class?: HTMLAttributes['class']
  ui?: { cell?: string }
}>()
const cls = useTableUI(() => ({ cell: [ui?.cell, normalizeClass(className)] }))
</script>

<template>
  <td data-slot="table-cell" :class="cls.cell">
    <slot />
  </td>
</template>
