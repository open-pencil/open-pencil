<script setup lang="ts">
import { focusStyles } from '@open-pencil/theme'

// A module of the project that exports several components, which it folds.
const { label, count, open } = defineProps<{ label: string; count: number; open: boolean }>()
const emit = defineEmits<{ toggle: [] }>()
</script>

<template>
  <button
    type="button"
    data-test-id="asset-project-module"
    :aria-expanded="open"
    :class="[
      'flex w-full items-center gap-2 rounded px-1.5 py-1 text-start text-xs leading-4 text-surface hover:bg-hover',
      focusStyles.ring
    ]"
    @click="emit('toggle')"
  >
    <span class="flex size-4 shrink-0 items-center justify-center">
      <icon-lucide-chevron-down v-if="open" class="size-3 text-muted" />
      <icon-lucide-chevron-right v-else data-direction="reading" class="size-3 text-muted" />
    </span>
    <span class="min-w-0 truncate">{{ label }}</span>
    <span class="min-w-8 flex-1 truncate text-end text-2xs leading-4 text-muted">{{ count }}</span>
  </button>
</template>
