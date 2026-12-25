<script setup lang="ts">
import { useClipboard } from '@vueuse/core'
import { ToastClose, ToastDescription, ToastRoot } from 'reka-ui'
import { computed } from 'vue'

import AppButton from '@/components/ui/button/AppButton.vue'
import IconButton from '@/components/ui/button/IconButton.vue'

import AppProgress from './AppProgress.vue'
import SeverityIcon from './SeverityIcon.vue'
import { useToastUI, toastProgressState, type ToastProps } from './toast'

const {
  message,
  variant = 'default',
  count = 1,
  progress = null,
  progressLabel,
  actionLabel,
  duration,
  copyable = false,
  copyLabel = '',
  copiedLabel = '',
  closeLabel = '',
  ui
} = defineProps<ToastProps>()

const emit = defineEmits<{ close: []; action: [] }>()

const { copy, copied } = useClipboard({ copiedDuring: 1500 })
const state = computed(() => toastProgressState(progress))
const { styles } = useToastUI({
  variants: () => ({ trailing: Boolean(actionLabel) || copyable, progress: state.value }),
  ui: () => ({
    root: ui?.root,
    icon: ui?.icon,
    content: ui?.content,
    message: ui?.message,
    count: ui?.count,
    progress: ui?.progress,
    action: ui?.action,
    controls: ui?.controls
  })
})
</script>

<template>
  <ToastRoot
    data-slot="toast"
    :duration="duration"
    :class="styles.root"
    :data-tone="variant"
    :data-progress="state"
    @update:open="
      (open) => {
        if (!open) emit('close')
      }
    "
  >
    <!-- A plain notice needs no icon; work in progress and problems do. -->
    <icon-lucide-loader-2 v-if="state !== 'none'" :class="styles.icon" aria-hidden="true" />
    <SeverityIcon v-else-if="variant !== 'default'" :severity="variant" :class="styles.icon" />
    <div :class="styles.content" data-slot="toast-content">
      <ToastDescription :class="styles.message">
        {{ message }}<span v-if="count > 1" :class="styles.count">×{{ count }}</span>
      </ToastDescription>
      <AppProgress
        v-if="progress"
        :amount="progress"
        :label="progressLabel"
        :aria-label="progressLabel ?? message"
        :class="styles.progress"
      />
      <slot />
    </div>
    <AppButton
      v-if="actionLabel"
      color="primary"
      variant="soft"
      :class="styles.action"
      @click="emit('action')"
    >
      {{ actionLabel }}
    </AppButton>
    <div v-if="copyable" :class="styles.controls">
      <IconButton size="sm" :label="copied ? copiedLabel : copyLabel" @click="copy(message)">
        <icon-lucide-check v-if="copied" class="size-3.5" aria-hidden="true" />
        <icon-lucide-copy v-else class="size-3.5" aria-hidden="true" />
      </IconButton>
      <ToastClose as-child>
        <IconButton size="sm" :label="closeLabel">
          <icon-lucide-x class="size-3.5" aria-hidden="true" />
        </IconButton>
      </ToastClose>
    </div>
  </ToastRoot>
</template>
