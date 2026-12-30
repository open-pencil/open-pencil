<script setup lang="ts">
import { focusStyles } from '@open-pencil/theme'
import { useMessages } from '@open-pencil/vue/i18n'

import AppCheckbox from '@/components/ui/toggle/AppCheckbox.vue'

const {
  name,
  detail = '',
  selected,
  selecting,
  busy
} = defineProps<{
  name: string
  /** What tells it from others of its name, such as its module. */
  detail?: string
  selected: boolean
  /** Whether any component is selected, which keeps every row's checkbox in view. */
  selecting: boolean
  busy: boolean
}>()
const emit = defineEmits<{ pick: [event: MouseEvent]; toggle: []; dragstart: [event: DragEvent] }>()

const messages = useMessages('panels/libraries/project-components')
</script>

<template>
  <div
    :class="[
      'group/component flex items-center gap-2 rounded px-1.5 text-xs leading-4 text-surface hover:bg-hover',
      selected && 'bg-hover'
    ]"
  >
    <span class="relative flex size-4 shrink-0 items-center justify-center">
      <icon-lucide-braces
        :class="[
          'size-3.5 text-component group-focus-within/component:opacity-0 group-hover/component:opacity-0',
          selecting && 'opacity-0'
        ]"
        aria-hidden="true"
      />
      <span
        :class="[
          'absolute inset-0 group-focus-within/component:opacity-100 group-hover/component:opacity-100',
          !selecting && 'opacity-0'
        ]"
      >
        <AppCheckbox
          :model-value="selected"
          :aria-label="messages.selectComponent({ name })"
          @update:model-value="emit('toggle')"
        />
      </span>
    </span>
    <button
      type="button"
      draggable="true"
      data-test-id="asset-project-component"
      :aria-busy="busy"
      :class="['flex min-w-0 flex-1 items-center gap-2 rounded py-1 text-start', focusStyles.ring]"
      @click="emit('pick', $event)"
      @dragstart="emit('dragstart', $event)"
    >
      <span class="min-w-0 truncate">{{ name }}</span>
      <span class="min-w-8 flex-1 truncate text-end text-2xs leading-4 text-muted">
        {{ detail }}
      </span>
    </button>
  </div>
</template>
