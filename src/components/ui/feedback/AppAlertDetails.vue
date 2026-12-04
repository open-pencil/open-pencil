<script setup lang="ts">
import { ref } from 'vue'

import AppCollapsible from '@/components/ui/collapsible/AppCollapsible.vue'

/**
 * Technical text, such as an error message or captured stderr, collapsed under a label in an
 * alert's details: monospace, so commands and paths read as they would be typed.
 */
const { label, detail } = defineProps<{ label: string; detail: string }>()
const open = ref(false)
</script>

<template>
  <AppCollapsible
    v-model:open="open"
    :label="label"
    :ui="{ trigger: 'text-muted hover:text-surface', content: 'mt-1' }"
  >
    <pre
      class="max-h-40 overflow-auto rounded border border-border bg-input p-2 font-mono text-2xs whitespace-pre-wrap text-muted"
      data-test-id="alert-detail"
      >{{ detail }}</pre>
  </AppCollapsible>
</template>
