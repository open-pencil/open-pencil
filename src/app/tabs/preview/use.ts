import { watchDebounced } from '@vueuse/core'
import { watch } from 'vue'

import { activeTab } from '@/app/tabs/state'

import { refreshTabPreview } from './cover'

/** How long the tab in front rests after a change before its preview is drawn again. */
const PREVIEW_REST_MS = 1000

/**
 * Keeps each tab's preview current: the tab in front draws its cover again once it rests after a
 * change, and draws it from its canvas's tiles as it leaves the front, before it gives its
 * renderer back.
 */
export function useTabPreviews(): void {
  const shownDocument = () => (activeTab.value?.kind === 'document' ? activeTab.value.store : null)

  watchDebounced(
    () => {
      const store = shownDocument()
      return store ? [store, store.state.canvasVersion] : null
    },
    () => {
      const store = shownDocument()
      if (store) refreshTabPreview(store)
    },
    { debounce: PREVIEW_REST_MS, immediate: true }
  )

  watch(
    shownDocument,
    (_, left) => {
      if (left) refreshTabPreview(left, { tilesOnly: true })
    },
    { flush: 'sync' }
  )
}
