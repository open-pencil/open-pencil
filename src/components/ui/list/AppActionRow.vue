<script setup lang="ts">
import { computed, normalizeClass, useAttrs } from 'vue'

import { useActionRowUI } from './action-row'

const { disabled, ui } = defineProps<{
  disabled?: boolean
  ui?: {
    root?: string
    leading?: string
    body?: string
    label?: string
    description?: string
    trailing?: string
  }
}>()
defineOptions({ inheritAttrs: false })
const attrs = useAttrs()
const forwardedAttrs = computed(() => {
  const { class: _class, ...rest } = attrs
  return rest
})
const { styles } = useActionRowUI({
  ui: () => ({
    root: [ui?.root, normalizeClass(attrs.class)],
    leading: ui?.leading,
    body: ui?.body,
    label: ui?.label,
    description: ui?.description,
    trailing: ui?.trailing
  })
})
</script>

<template>
  <button
    v-bind="forwardedAttrs"
    type="button"
    :disabled="disabled"
    data-slot="action-row"
    :class="styles.root"
  >
    <span v-if="$slots.leading" data-slot="leading" :class="styles.leading"
      ><slot name="leading"
    /></span>
    <span data-slot="body" :class="styles.body">
      <span data-slot="label" :class="styles.label"><slot /></span>
      <span v-if="$slots.description" data-slot="description" :class="styles.description"
        ><slot name="description"
      /></span>
    </span>
    <span v-if="$slots.trailing" data-slot="trailing" :class="styles.trailing"
      ><slot name="trailing"
    /></span>
  </button>
</template>
