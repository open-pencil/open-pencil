<script setup lang="ts">
import { useInputGroupUI, type InputGroupProps } from './group'

const { size, disabled = false, ui } = defineProps<InputGroupProps>()

const { styles, variants } = useInputGroupUI({
  variants: () => ({ size, disabled }),
  ui: () => ui
})
</script>

<template>
  <div
    data-slot="input-group"
    :data-size="variants.size"
    :data-disabled="disabled || undefined"
    :class="styles.root"
  >
    <div v-if="$slots.attachment" data-slot="input-group-attachment" :class="styles.attachment">
      <slot name="attachment" />
    </div>
    <div data-slot="input-group-control" :class="styles.control">
      <slot />
    </div>
    <div data-slot="input-group-toolbar" :class="styles.toolbar">
      <slot name="leading" />
      <div data-slot="input-group-model" :class="styles.model">
        <slot name="model" />
      </div>
      <div data-slot="input-group-actions" :class="styles.actions">
        <slot name="actions" />
      </div>
    </div>
  </div>
</template>
