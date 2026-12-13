import { watchDebounced } from '@vueuse/core'
import { watch } from 'vue'

import { activeTab } from '@/app/tabs/state'

import { refreshTabPreview } from './cover'

/** How long the tab in front rests after a change before its preview is drawn again. */
const PREVIEW_REST_MS = 1000

/**
 * Keeps each tab's preview current: the tab in front draws its cover again once it rests after a
 * change and once its canvas can draw, and as it leaves the front with a change not drawn yet,
 * before it gives its renderer back.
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
      if (left) refreshTabPreview(left)
    },
    { flush: 'sync' }
  )

  // A canvas slow to start may draw nothing new once it can, so the cover is drawn then too.
  watch(
    shownDocument,
    (store) => {
      void store?.canvasReady.then(() => {
        if (shownDocument() === store) refreshTabPreview(store)
        return undefined
      })
    },
    { immediate: true }
  )
}
