<script setup lang="ts">
import { computed, useTemplateRef } from 'vue'

import { useMessages } from '@open-pencil/vue/i18n'
import type { ToolbarSide } from '@open-pencil/vue/primitives/Toolbar'

import { useToolbarClearance } from '@/app/editor/toolbar/clearance'
import { useInterfaceDirection } from '@/app/i18n/direction'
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
  toolbarShown = true,
  toolbar = null,
  toolbarSide = 'bottom',
  chatOpen = false,
  motion = null
} = defineProps<{
  documentName: string
  mode: 'collapsed' | 'preview'
  /** The shortcut of the way back: Toggle UI, or leaving preview. */
  shortcut: string
  /** Whether the toolbar stays over the canvas, which the pill shows and hides. */
  toolbarShown?: boolean
  /** The toolbar's box over the same canvas, which the pill keeps clear of; none while it is away. */
  toolbar?: HTMLElement | null
  /** The canvas edge the toolbar is docked to. */
  toolbarSide?: ToolbarSide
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

// The corner stays put and lets clicks through; the bar inside it moves clear of the toolbar.
const corner = useTemplateRef('corner')
const clearance = useToolbarClearance(
  corner,
  () => toolbar,
  () => toolbarSide,
  useInterfaceDirection()
)
/** Within the canvas, less the corner's inset at both ends, and up to a toolbar on the far edge. */
const maxWidth = computed(() => {
  const { inline, room } = clearance.value
  const canvas = `100% - 3.5rem - ${inline}px`
  return room === null ? `calc(${canvas})` : `min(${canvas}, ${room}px)`
})
</script>

<template>
  <div
    ref="corner"
    class="pointer-events-none absolute top-7 inset-s-7 z-10 flex"
    :style="{ maxWidth }"
  >
    <div
      class="pointer-events-auto relative flex min-w-0 items-center gap-2 rounded-lg border border-border bg-panel px-2 py-1 shadow-sm"
      :class="{
        'mt-2': clearance.block > 0,
        'ms-2': clearance.inline > 0,
        'me-2': clearance.room !== null
      }"
      :style="{
        insetBlockStart: `${clearance.block}px`,
        insetInlineStart: `${clearance.inline}px`
      }"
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
        v-if="mode === 'collapsed'"
        toggle
        :active="toolbarShown"
        :label="toolbarShown ? editor.hideToolbar : editor.showToolbar"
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
  </div>
</template>
