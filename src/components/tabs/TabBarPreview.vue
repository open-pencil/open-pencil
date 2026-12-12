<script setup lang="ts">
import { autoUpdate, offset, shift, useFloating } from '@floating-ui/vue'
import { tv } from 'tailwind-variants'
import { computed, shallowRef, watch } from 'vue'

import { useMessages } from '@open-pencil/vue/i18n'

import type { EditorStore } from '@/app/editor/session'
import { useDateFormat } from '@/app/i18n/date'
import { loadTabPreview, tabPreviewDocument, tabPreviewURL } from '@/app/tabs/preview/cover'
import tabPreviewTheme from '@/theme/tabs/preview'

const TAB_PREVIEW_OFFSET = 4
const TAB_PREVIEW_VIEWPORT_PADDING = 8

const { anchor, store, descriptionId } = defineProps<{
  /** The tab the card hangs from. */
  anchor: HTMLElement
  store: EditorStore
  /** The id of the edited time, which the tab names as its description. */
  descriptionId: string
}>()

const styles = tv(tabPreviewTheme)()
const files = useMessages('files')
const dates = useDateFormat()

const card = shallowRef<HTMLElement>()
const reference = computed(() => anchor)
const { floatingStyles, isPositioned } = useFloating(reference, card, {
  placement: 'bottom-start',
  strategy: 'fixed',
  // Position with left and top: the fade-in animation owns transform, and would otherwise slide
  // the card in from the corner it starts at.
  transform: false,
  middleware: [offset(TAB_PREVIEW_OFFSET), shift({ padding: TAB_PREVIEW_VIEWPORT_PADDING })],
  whileElementsMounted: autoUpdate
})

const previewURL = computed(() => tabPreviewURL(store))
const edited = computed(() => {
  const time = dates.relative(store.lastEditedAt())
  return time ? files.value.tabEdited({ time }) : ''
})

// A document opening into the tab gets its file only once it is read, so the file's cover is read
// again as the file or the document changes.
watch(
  () => [store, store.getDocumentFilePath(), tabPreviewDocument(store)] as const,
  ([shown]) => void loadTabPreview(shown),
  { immediate: true }
)
</script>

<template>
  <Teleport to="body">
    <!-- The card repeats what the tab says; its edited time reaches screen readers as the tab's description. -->
    <div
      ref="card"
      data-test-id="tabbar-preview"
      aria-hidden="true"
      :class="styles.root()"
      :style="[floatingStyles, isPositioned ? undefined : { visibility: 'hidden' }]"
    >
      <span :class="styles.preview()">
        <img v-if="previewURL" :src="previewURL" alt="" :class="styles.image()" />
        <icon-lucide-file-image v-else :class="styles.fallback()" />
      </span>
      <span :class="styles.body()">
        <span data-slot="name" :class="styles.name()">{{ store.state.documentName }}</span>
        <span v-if="edited" :id="descriptionId" data-slot="metadata" :class="styles.metadata()">{{
          edited
        }}</span>
      </span>
    </div>
  </Teleport>
</template>
