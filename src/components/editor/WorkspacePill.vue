<script setup lang="ts">
import { useTemplateRef } from 'vue'

import { useMessages } from '@open-pencil/vue/i18n'

import { resolvedAppTheme } from '@/app/shell/theme'
import BrandMark from '@/components/brand/BrandMark.vue'
import AppButton from '@/components/ui/button/AppButton.vue'
import IconButton from '@/components/ui/button/IconButton.vue'

/**
 * The pill of the canvas-only layout: the document name and the way back. In preview it says
 * so, pauses and plays the page's motion, resets the controls and the motion, and leaves preview.
 */
const {
  documentName,
  mode,
  shortcut,
  toolbar = null,
  chatOpen = false,
  motion = null
} = defineProps<{
  documentName: string
  mode: 'collapsed' | 'preview'
  /** The shortcut of the way back: Toggle UI, or leaving preview. */
  shortcut: string
  /** Whether the toolbar stays over the canvas, which the pill changes; none in a view without tools. */
  toolbar?: 'shown' | 'hidden' | null
  /** Whether the AI chat floats over the canvas, which the pill opens and closes. */
  chatOpen?: boolean
  /** Whether preview plays the page's motion or holds it paused; none without motion. */
  motion?: 'playing' | 'paused' | null
}>()
const emit = defineEmits<{
  showUi: []
  toggleToolbar: []
  toggleChat: []
  reset: []
  leave: []
  toggleMotion: []
}>()
const editor = useMessages('editor')

const bar = useTemplateRef('bar')
/** The bar over the canvas, for the toolbar to keep under. */
defineExpose({ bar })
</script>

<template>
  <div
    ref="bar"
    class="absolute top-7 inset-s-7 z-10 flex max-w-[calc(100%-3.5rem)] items-center gap-2 rounded-lg border border-border bg-panel px-2 py-1 shadow-sm"
    :data-mode="mode"
  >
    <BrandMark variant="app-icon" :appearance="resolvedAppTheme" class="size-6 shrink-0" />
    <span data-test-id="editor-document-name" class="min-w-0 truncate text-xs text-surface">{{
      documentName
    }}</span>
    <IconButton
      v-if="mode === 'collapsed'"
      :label="editor.showUI({ shortcut })"
      data-test-id="editor-show-ui"
      class="ms-1"
      @click="emit('showUi')"
    >
      <icon-lucide-sidebar class="size-3.5" />
    </IconButton>
    <IconButton
      v-if="mode === 'collapsed' && toolbar"
      toggle
      :active="toolbar === 'shown'"
      :label="toolbar === 'shown' ? editor.hideToolbar : editor.showToolbar"
      data-test-id="editor-toggle-toolbar"
      @click="emit('toggleToolbar')"
    >
      <icon-lucide-pencil-ruler class="size-3.5" />
    </IconButton>
    <IconButton
      v-if="mode === 'collapsed'"
      toggle
      :active="chatOpen"
      :label="chatOpen ? editor.closeChat : editor.openChat"
      data-test-id="editor-toggle-chat"
      @click="emit('toggleChat')"
    >
      <icon-lucide-sparkles class="size-3.5" />
    </IconButton>
    <template v-else>
      <span
        class="ms-1 flex h-5 items-center gap-1 rounded bg-accent/15 px-1.5 text-3xs font-medium text-primary"
      >
        <icon-lucide-play class="size-3" />
        {{ editor.previewing }}
      </span>
      <IconButton
        v-if="motion"
        :label="motion === 'playing' ? editor.pausePreview : editor.playPreview"
        data-property="preview-motion"
        @click="emit('toggleMotion')"
      >
        <icon-lucide-pause v-if="motion === 'playing'" class="size-3.5" />
        <icon-lucide-play v-else class="size-3.5" />
      </IconButton>
      <AppButton size="xs" variant="soft" data-property="preview-reset" @click="emit('reset')">
        <icon-lucide-rotate-ccw class="size-3" />
        {{ editor.resetPreview }}
      </AppButton>
      <IconButton
        :label="editor.leavePreview({ shortcut })"
        data-property="preview-leave"
        @click="emit('leave')"
      >
        <icon-lucide-x class="size-3.5" />
      </IconButton>
    </template>
  </div>
</template>
