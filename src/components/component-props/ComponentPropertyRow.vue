<script setup lang="ts">
import { useId } from 'vue'

import Tip from '@/components/ui/overlay/Tip.vue'

/**
 * One instance property: its name on the left, its value control on the right. A property that
 * says what it does says it to whoever hovers the row or moves to its control by keyboard, and
 * to a screen reader as the row's description.
 */
const { name, description } = defineProps<{ name: string; description?: string }>()
const id = useId()
const nameId = `${id}-name`
const descriptionId = `${id}-description`
</script>

<template>
  <div
    class="grid min-h-7 grid-cols-[minmax(0,5.5rem)_minmax(0,1fr)] items-center gap-2"
    :role="description ? 'group' : undefined"
    :aria-labelledby="description ? nameId : undefined"
    :aria-describedby="description ? descriptionId : undefined"
  >
    <Tip :label="description" side="left">
      <span :id="nameId" class="truncate text-xs text-muted">{{ name }}</span>
      <slot />
    </Tip>
    <span v-if="description" :id="descriptionId" class="sr-only">{{ description }}</span>
  </div>
</template>
