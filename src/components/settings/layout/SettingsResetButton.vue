<script setup lang="ts">
import { useMessages } from '@open-pencil/vue/i18n'

import IconButton from '@/components/ui/button/IconButton.vue'

/**
 * Puts one setting back to its default. A row shows it only while its value differs from the
 * default, as VS Code's settings do, so an unchanged page shows none. It reaches into the row's
 * padding rather than its height, taking no more than a switch's 16 px, so a row of short
 * controls, such as swatches or a switch, keeps its height when it appears.
 */
const { disabled = false } = defineProps<{
  /** The setting can't change right now, as when its control is disabled. */
  disabled?: boolean
}>()
const emit = defineEmits<{ reset: [] }>()
const settings = useMessages('settings')
</script>

<template>
  <IconButton
    :label="settings.resetToDefault"
    size="sm"
    class="-my-1.5"
    :disabled="disabled"
    data-settings-reset
    @click.prevent="emit('reset')"
  >
    <icon-lucide-rotate-ccw class="size-3.5" />
  </IconButton>
</template>
