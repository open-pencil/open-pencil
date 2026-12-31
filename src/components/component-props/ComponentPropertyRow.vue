<script setup lang="ts">
import Tip from '@/components/ui/overlay/Tip.vue'

/**
 * One instance property: its name on the left, its value control on the right. A property that
 * says what it does says it to whoever hovers its name.
 */
const { name, description } = defineProps<{ name: string; description?: string }>()
</script>

<template>
  <div class="grid min-h-7 grid-cols-[minmax(0,5.5rem)_minmax(0,1fr)] items-center gap-2">
    <Tip v-if="description" :label="description" side="left">
      <span class="truncate text-xs text-muted">{{ name }}</span>
    </Tip>
    <span v-else class="truncate text-xs text-muted">{{ name }}</span>
    <slot />
  </div>
</template>
