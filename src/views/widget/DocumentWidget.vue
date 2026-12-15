<script setup lang="ts">
import { usePreferredDark } from '@vueuse/core'
import { computed, watchEffect } from 'vue'

import { useMessages } from '@open-pencil/vue/i18n'

import { applyPageTheme } from '@/app/settings/theme'
import { useDocumentWidget } from '@/app/widget/document'
import AppButton from '@/components/ui/button/AppButton.vue'
import AppCopyButton from '@/components/ui/button/AppCopyButton.vue'

/**
 * The document a Cloud MCP tool worked on, under the tool's answer in an AI app: Cloud's
 * read-only embed of it, live as it changes, and the ways out of the chat, which are full
 * screen, its link, and the editor.
 */
const t = useMessages('cloud/widget')
const {
  view,
  unavailable,
  linkFailed,
  theme: hostTheme,
  canFullscreen,
  fullscreen,
  toggleFullscreen,
  openInEditor
} = useDocumentWidget()

const prefersDark = usePreferredDark()
const theme = computed(() => hostTheme.value ?? (prefersDark.value ? 'dark' : 'light'))
watchEffect(() => applyPageTheme(theme.value))
/** The embed in the app's theme, which its own frame cannot read from the app. */
const embedURL = computed(() => {
  if (!view.value) return undefined
  const url = new URL(view.value.embed_url)
  url.searchParams.set('theme', theme.value)
  return url.href
})
</script>

<template>
  <main class="flex flex-col gap-2 text-sm text-surface" :class="fullscreen ? 'h-dvh' : ''">
    <div
      class="relative overflow-hidden bg-canvas"
      :class="fullscreen ? 'min-h-0 flex-1' : 'h-105 rounded-lg'"
    >
      <iframe
        v-if="view"
        :src="embedURL"
        :aria-label="view.name"
        class="absolute inset-0 size-full border-0"
      />
      <p v-else class="absolute inset-0 grid place-items-center p-4 text-center text-muted">
        {{ unavailable ? t.unavailable : t.opening }}
      </p>
    </div>
    <div v-if="view" class="flex items-center gap-2 px-0.5" :class="fullscreen ? 'px-2 pb-2' : ''">
      <span class="min-w-0 flex-1 truncate text-muted" :role="linkFailed ? 'status' : undefined">
        {{ linkFailed ? t.linkFailed : view.name }}
      </span>
      <AppButton v-if="canFullscreen" @click="toggleFullscreen">
        <template #leading>
          <icon-lucide-minimize-2 v-if="fullscreen" aria-hidden="true" />
          <icon-lucide-maximize-2 v-else aria-hidden="true" />
        </template>
        {{ fullscreen ? t.exitFullScreen : t.fullScreen }}
      </AppButton>
      <AppCopyButton :value="view.url" :label="t.copyLink" :copied-label="t.copied">
        <template #icon><icon-lucide-link aria-hidden="true" /></template>
      </AppCopyButton>
      <AppButton color="primary" variant="solid" @click="openInEditor">
        {{ t.openInEditor }}
      </AppButton>
    </div>
  </main>
</template>
