<script setup lang="ts">
import AppCopyButton from '@/components/ui/button/AppCopyButton.vue'

import { useCopyFieldUI, type CopyFieldLook, type CopyFieldUI } from './copy-field'

/**
 * Read-only text with an icon button that copies it and briefly confirms, its label the button's
 * tooltip; without `copyLabel`, only the text, for a code shown to compare rather than to paste.
 * The text is a command, an address, or a code, so it reads left to right in any interface.
 */
const { value, copyLabel, copiedLabel, look, ui } = defineProps<{
  value: string
  copyLabel?: string
  copiedLabel?: string
  look?: CopyFieldLook
  ui?: CopyFieldUI
}>()

const { styles, variants } = useCopyFieldUI({ variants: () => ({ look }), ui: () => ui })
</script>

<template>
  <div data-slot="copy-field" :data-look="variants.look" :class="styles.root">
    <code dir="ltr" :class="styles.value">{{ value }}</code>
    <AppCopyButton
      v-if="copyLabel && copiedLabel"
      :value="value"
      :label="copyLabel"
      :copied-label="copiedLabel"
      icon
      :class="styles.copy"
    />
  </div>
</template>
