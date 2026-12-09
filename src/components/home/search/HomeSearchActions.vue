<script setup lang="ts">
import { templateRef } from '@vueuse/core'
import { nextTick, ref, watch } from 'vue'

import type { DocumentKind } from '@open-pencil/scene-graph'
import { focusStyles } from '@open-pencil/theme'
import { useViewportKind } from '@open-pencil/vue/editor/viewport-kind'
import { useMessages } from '@open-pencil/vue/i18n'
import { vTestId } from '@open-pencil/vue/testing'

import { openFileDialog } from '@/app/shell/menu/use'
import { activeTab } from '@/app/tabs'
import { DOCUMENT_KIND_ICONS } from '@/components/document/kinds'
import AppButton from '@/components/ui/button/AppButton.vue'
import IconButton from '@/components/ui/button/IconButton.vue'
import AppInput from '@/components/ui/input/AppInput.vue'
import Tip from '@/components/ui/overlay/Tip.vue'

import HomeJoinRoom from './HomeJoinRoom.vue'

const { destination = null, creatingDisabled = false } = defineProps<{
  /** The place a new design is created in, when it is not a local file. */
  destination?: string | null
  /** Home does not know yet where a new design would go, as while Cloud checks the session. */
  creatingDisabled?: boolean
}>()
const emit = defineEmits<{ 'new-document': [kind: DocumentKind] }>()

/** What Home offers to create, side by side, as Figma's Home and New tab offer theirs. */
const CREATE_CHOICES = [
  { kind: 'design', label: 'createDesign', icon: DOCUMENT_KIND_ICONS.design },
  { kind: 'board', label: 'createBoard', icon: DOCUMENT_KIND_ICONS.board },
  { kind: 'slides', label: 'createSlides', icon: DOCUMENT_KIND_ICONS.slides },
  { kind: 'pixel', label: 'createPixel', icon: DOCUMENT_KIND_ICONS.pixel }
] as const satisfies ReadonlyArray<{ kind: DocumentKind; label: string; icon: unknown }>
const query = defineModel<string>({ required: true })
defineSlots<{
  /** Where Home lists files from, as the phone header's title. */ location?: () => unknown
}>()
const menu = useMessages('menu')
const files = useMessages('files')
const { isMobile, isTouch } = useViewportKind()
const searchInput = templateRef<{ focus: (options?: FocusOptions) => void }>('searchInput')

function focusSearch(onCleanup: (cleanup: () => void) => void): void {
  // Focusing the field would raise a touch screen's keyboard over the page.
  const tab = activeTab.value
  if (isTouch.value || !tab || tab.kind === 'document') return
  const tabId = tab.id
  const previousFocus = document.activeElement
  if (previousFocus instanceof HTMLElement && previousFocus.closest('[role="tablist"]')) return
  let cancelled = false
  onCleanup(() => {
    cancelled = true
  })
  void nextTick(() => {
    if (cancelled || isTouch.value || activeTab.value?.id !== tabId) return
    if (document.activeElement !== previousFocus) return
    searchInput.value?.focus({ preventScroll: true })
  })
}

/** The phone header keeps search behind its button until it is wanted, or a search is on. */
const searchOpen = ref(false)
async function openSearch(): Promise<void> {
  searchOpen.value = true
  await nextTick()
  searchInput.value?.focus()
}

watch(
  () => activeTab.value?.id,
  (_id, _previousId, onCleanup) => focusSearch(onCleanup),
  { immediate: true, flush: 'post' }
)
</script>

<template>
  <!-- A phone: the place as the title, actions as icons, and what to create as one row. -->
  <div v-if="isMobile" class="mb-5 flex flex-col gap-3" data-test-id="home-phone-header">
    <div class="flex items-center gap-1">
      <div class="flex min-w-0 flex-1"><slot name="location" /></div>
      <IconButton
        v-if="!searchOpen && !query"
        :label="files.searchFiles"
        :size="isTouch ? 'lg' : 'md'"
        side="bottom"
        data-test-id="home-search-open"
        @click="openSearch"
      >
        <icon-lucide-search class="size-4" />
      </IconButton>
      <IconButton
        :label="menu.open"
        :size="isTouch ? 'lg' : 'md'"
        side="bottom"
        data-test-id="home-open-file"
        @click="openFileDialog"
      >
        <icon-lucide-folder-open class="size-4" />
      </IconButton>
      <HomeJoinRoom compact :size="isTouch ? 'lg' : 'md'" />
    </div>
    <AppInput
      v-if="searchOpen || query"
      ref="searchInput"
      v-model="query"
      type="search"
      name="file-search"
      autocomplete="off"
      size="md"
      :density="isTouch ? 'comfortable' : 'compact'"
      :placeholder="files.searchFiles"
      :aria-label="files.searchFiles"
      @blur="searchOpen = false"
    >
      <template #leading><icon-lucide-search class="size-4" /></template>
    </AppInput>
    <div class="grid grid-cols-3 gap-2">
      <button
        v-for="choice in CREATE_CHOICES"
        :key="choice.kind"
        type="button"
        :class="[
          'flex flex-col items-center gap-2 rounded-xl border border-border bg-panel px-2 py-4 text-xs font-medium text-surface transition-colors hover:bg-hover disabled:opacity-50',
          focusStyles.ring
        ]"
        v-test-id="`home-new-${choice.kind}`"
        :disabled="creatingDisabled"
        @click="emit('new-document', choice.kind)"
      >
        <component :is="choice.icon" class="size-5 text-muted" />
        {{ files[choice.label] }}
      </button>
    </div>
  </div>
  <div v-else class="mb-4 flex flex-col gap-3 md:mb-6 md:flex-row md:items-center">
    <AppInput
      ref="searchInput"
      v-model="query"
      type="search"
      name="file-search"
      autocomplete="off"
      class="md:flex-1"
      size="md"
      :density="isTouch ? 'comfortable' : 'compact'"
      :placeholder="files.searchRecentAndStorageFiles"
      :aria-label="files.searchFiles"
    >
      <template #leading><icon-lucide-search class="size-4" /></template>
    </AppInput>
    <div class="grid grid-cols-2 gap-2 md:contents">
      <div class="col-span-2 grid md:contents">
        <HomeJoinRoom :size="isTouch ? 'lg' : 'md'" />
      </div>
      <AppButton
        :size="isTouch ? 'lg' : 'md'"
        variant="outline"
        class="col-span-2 md:col-span-1"
        data-test-id="home-open-file"
        @click="openFileDialog"
      >
        <template #leading><icon-lucide-folder-open class="size-3.5" /></template>
        {{ menu.open }}
      </AppButton>
      <Tip
        v-for="choice in CREATE_CHOICES"
        :key="choice.kind"
        :label="destination ? files.createIn({ place: destination }) : ''"
        :disabled="!destination"
        side="bottom"
      >
        <AppButton
          :size="isTouch ? 'lg' : 'md'"
          variant="outline"
          :data-test-id="`home-new-${choice.kind}`"
          :disabled="creatingDisabled"
          @click="emit('new-document', choice.kind)"
        >
          <template #leading><component :is="choice.icon" class="size-3.5" /></template>
          {{ files[choice.label] }}
        </AppButton>
      </Tip>
    </div>
  </div>
</template>
