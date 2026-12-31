<script setup lang="ts">
import { tv } from 'tailwind-variants'
import { computed } from 'vue'

import { useMessages } from '@open-pencil/vue/i18n'

import type { CodeStatus } from '@/components/code-editor/status'
import AppCopyButton from '@/components/ui/button/AppCopyButton.vue'
import statusTheme from '@/theme/feedback/status'

/**
 * What lies under a code editor whose text changes the canvas: why it could not, how far the
 * change is, and a button that copies the text.
 */
const { status, error, text, copied } = defineProps<{
  status: CodeStatus
  /** Why the text could not be applied; empty when it could. */
  error: string
  /** What the bar says of the status. */
  text: string
  /** The text the button copies; without it only the error is shown. */
  copied?: string
}>()
defineSlots<{
  /** Actions before the copy button. */
  default?(): unknown
}>()
const common = useMessages('common')

const tone = computed(() => {
  if (status === 'error') return 'error'
  return status === 'updated' ? 'success' : 'neutral'
})
const styles = computed(() => tv(statusTheme)({ tone: tone.value }))
</script>

<template>
  <div
    v-if="error"
    role="alert"
    data-test-id="code-panel-error"
    class="shrink-0 border-t border-error-border bg-error-bg px-3 py-2 text-2xs leading-snug text-error"
  >
    {{ error }}
  </div>
  <footer
    v-if="copied !== undefined"
    class="flex shrink-0 items-center justify-between gap-2 border-t border-border px-3 py-2"
  >
    <span
      data-test-id="code-panel-status"
      class="min-w-0 truncate"
      :data-tone="tone"
      :class="styles.text()"
    >
      {{ text }}
    </span>
    <div class="flex items-center gap-1">
      <slot />
      <AppCopyButton
        :value="copied"
        :label="common.copy"
        :copied-label="common.copied"
        size="xs"
        data-test-id="code-panel-copy"
      />
    </div>
  </footer>
</template>
