import { computed } from 'vue'

import { promptSuggestions } from '@/app/ai/chat/preferences'
import { activeTab } from '@/app/tabs'

import { promptSuggestionGroupsFor } from './list'

/** The example requests the chat offers for the active document, none with the preference off. */
export function useChatSuggestions() {
  const store = computed(() =>
    activeTab.value?.kind === 'document' ? activeTab.value.store : null
  )
  // A boolean of its own, so the groups change when the page fills or empties and not per edit.
  const hasLayers = computed(() => {
    const current = store.value
    if (!current) return false
    void current.state.sceneVersion
    const page = current.graph.getNode(current.state.currentPageId)
    return (page?.childIds.length ?? 0) > 0
  })
  return computed(() =>
    store.value && promptSuggestions.value
      ? promptSuggestionGroupsFor(store.value.state.documentKind, hasLayers.value)
      : []
  )
}
