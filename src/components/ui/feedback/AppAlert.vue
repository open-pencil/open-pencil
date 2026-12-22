<script setup lang="ts">
import { computed, useId, useSlots } from 'vue'

import { useAlertUI, type AlertProps } from './alert'
const {
  heading,
  description,
  tone,
  announce = 'whole',
  actionsPlacement = 'end',
  ui
} = defineProps<AlertProps>()
const slots = useSlots()
const id = useId()

const announcesWhole = computed(() => announce === 'whole')
const { styles, variants } = useAlertUI({
  variants: () => ({ tone }),
  ui: () => ({
    root: ui?.root,
    icon: ui?.icon,
    content: ui?.content,
    heading: ui?.heading,
    description: ui?.description,
    details: ui?.details,
    actions: ui?.actions
  })
})
/** The tone in effect, a theme's default included, which the role and icon follow as the colors do. */
const shownTone = computed(() => variants.value.tone)
const liveRole = computed(() =>
  shownTone.value === 'error' || shownTone.value === 'warning' ? 'alert' : 'status'
)
</script>

<template>
  <div
    :class="styles.root"
    :role="announcesWhole ? liveRole : 'group'"
    :data-tone="shownTone"
    data-slot="alert"
    :aria-labelledby="`${id}-heading`"
    :aria-atomic="announcesWhole ? 'true' : undefined"
  >
    <icon-lucide-circle-alert
      v-if="shownTone === 'error'"
      :class="styles.icon"
      aria-hidden="true"
    />
    <icon-lucide-triangle-alert
      v-else-if="shownTone === 'warning'"
      :class="styles.icon"
      aria-hidden="true"
    />
    <icon-lucide-circle-check
      v-else-if="shownTone === 'success'"
      :class="styles.icon"
      aria-hidden="true"
    />
    <icon-lucide-info v-else :class="styles.icon" aria-hidden="true" />
    <div :class="styles.content">
      <p
        :id="`${id}-heading`"
        :class="styles.heading"
        :role="announcesWhole ? undefined : liveRole"
        data-slot="alert-heading"
      >
        {{ heading }}
      </p>
      <div
        v-if="slots.actions && actionsPlacement === 'heading'"
        :class="styles.actions"
        data-slot="alert-actions"
      >
        <slot name="actions" />
      </div>
      <div
        v-if="description || slots.default"
        :class="styles.description"
        data-slot="alert-description"
      >
        <slot>{{ description }}</slot>
      </div>
      <div v-if="slots.details" :class="styles.details" data-slot="alert-details">
        <slot name="details" />
      </div>
      <div
        v-if="slots.actions && actionsPlacement === 'end'"
        :class="styles.actions"
        data-slot="alert-actions"
      >
        <slot name="actions" />
      </div>
    </div>
  </div>
</template>
