<script setup lang="ts">
import { useMessages } from '@open-pencil/vue/i18n'

import AppButton from '@/components/ui/button/AppButton.vue'

// Places the project's selected components together, under the list so it stays in view.
const { count, busy } = defineProps<{ count: number; busy: boolean }>()
const emit = defineEmits<{ place: []; clear: [] }>()

const messages = useMessages('panels/libraries/project-components')
</script>

<template>
  <div class="flex shrink-0 items-center gap-1 border-t border-border px-2 py-2">
    <AppButton
      color="primary"
      variant="solid"
      size="sm"
      class="min-w-0 flex-1"
      data-test-id="assets-place-selected"
      :disabled="busy"
      @click="emit('place')"
    >
      {{ messages.placeSelected(count) }}
    </AppButton>
    <AppButton
      color="neutral"
      variant="ghost"
      size="sm"
      shape="square"
      :aria-label="messages.clearSelection"
      @click="emit('clear')"
    >
      <icon-lucide-x class="size-3.5" />
    </AppButton>
  </div>
</template>
