<script setup lang="ts">
import type { DesignIssueSeverity } from '@open-pencil/core/canvas'

import { useSeverityIconUI } from './severity'

const { severity, class: className } = defineProps<{
  severity: DesignIssueSeverity
  class?: string
}>()
const { styles } = useSeverityIconUI({
  variants: () => ({ severity }),
  ui: () => ({ base: className })
})
</script>

<template>
  <icon-lucide-circle-alert v-if="severity === 'error'" aria-hidden="true" :class="styles.base" />
  <icon-lucide-triangle-alert
    v-else-if="severity === 'warning'"
    aria-hidden="true"
    :class="styles.base"
  />
  <icon-lucide-lightbulb v-else aria-hidden="true" :class="styles.base" />
</template>
