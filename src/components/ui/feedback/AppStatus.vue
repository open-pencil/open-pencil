<script setup lang="ts">
import { type StatusTone } from '@/theme/feedback/status'

import { useStatusUI } from './status'

/** A state as a coloured dot and its label, announced politely when it changes. */
const { tone = 'neutral' } = defineProps<{ tone?: StatusTone }>()
const { styles } = useStatusUI({ variants: () => ({ tone }) })
</script>

<template>
  <span :class="styles.indicator" role="status" :data-tone="tone">
    <span :class="styles.dot" aria-hidden="true" />
    <slot />
  </span>
</template>
