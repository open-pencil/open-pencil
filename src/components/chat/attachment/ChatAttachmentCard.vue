<script setup lang="ts">
import { useObjectUrl } from '@vueuse/core'
import { computed, ref, toRef } from 'vue'

import { focusStyles } from '@open-pencil/theme'
import { useMessages } from '@open-pencil/vue/i18n'

import type { AttachmentPresentation } from '@/app/ai/attachment/presentation/types'
import { AppDialogBody, AppDialogHeader, AppDialogRoot } from '@/components/ui/dialog'

const { attachment } = defineProps<{ attachment: AttachmentPresentation }>()
const messages = useMessages('ai/attachments')
const viewerOpen = ref(false)
const previewURL = useObjectUrl(toRef(() => attachment.preview))
const typeLabel = computed(() => {
  if (attachment.kind === 'image')
    return attachment.mediaType.split('/')[1]?.toUpperCase() ?? 'Image'
  return attachment.nodeType
    .toLowerCase()
    .replaceAll('_', ' ')
    .replace(/^./, (character) => character.toUpperCase())
})
const dimensions = computed(
  () => `${Math.round(attachment.originalSize.x)} × ${Math.round(attachment.originalSize.y)}`
)
</script>

<template>
  <button
    type="button"
    :aria-label="messages.viewAttachment({ name: attachment.name })"
    :class="[
      'block overflow-hidden rounded-lg border border-border bg-panel-field text-start shadow-xs transition-colors hover:border-muted',
      focusStyles.ring
    ]"
    @click="viewerOpen = true"
  >
    <!-- The button names the attachment; its thumbnail and caption need no second name. -->
    <img
      v-if="previewURL"
      :src="previewURL"
      alt=""
      class="h-20 w-28 border-b border-border bg-canvas object-contain"
    />
    <span class="block max-w-28 truncate px-1.5 py-1 text-4xs leading-tight text-surface">
      {{ attachment.name }}
    </span>
  </button>

  <AppDialogRoot v-model:open="viewerOpen" size="xl">
    <AppDialogHeader
      :heading="attachment.name"
      :description="messages.attachmentPreview"
      :close-label="messages.closeAttachmentPreview"
    />
    <AppDialogBody class="flex min-h-0 items-center justify-center bg-canvas p-4">
      <img
        v-if="previewURL"
        :src="previewURL"
        :alt="attachment.name"
        class="max-h-[75vh] max-w-full object-contain"
      />
    </AppDialogBody>
    <div class="border-t border-border px-4 py-2 text-xs text-muted">
      {{ typeLabel }} · {{ dimensions }}
    </div>
  </AppDialogRoot>
</template>
