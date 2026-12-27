import { reactive, watch } from 'vue'

import type { EditorStore } from '@/app/editor/session'
import { activeTab } from '@/app/tabs'
import type { PermissionNotice } from '@/app/tauri/host'

/**
 * What a document's agent holds for the person outside its chat: the permission questions it
 * waits on, and how its last reply ended while the document was in a background tab.
 */
export interface ChatAttention {
  waiting: Set<number>
  unseen: 'finished' | 'failed' | null
}

const attentions = new WeakMap<EditorStore, ChatAttention>()

export function attentionOf(store: EditorStore): ChatAttention {
  let attention = attentions.get(store)
  if (!attention) {
    attention = reactive<ChatAttention>({ waiting: new Set(), unseen: null })
    attentions.set(store, attention)
  }
  return attention
}

// Showing a document's tab shows how its reply ended.
watch(
  () => activeTab.value?.store,
  (store) => {
    if (store) attentionOf(store).unseen = null
  }
)

/**
 * A reply in `store`'s document ended: it waits on nothing any more, and one that ended on its own
 * in a background tab is marked unseen; one the person stopped, or that lost its connection, is not.
 */
export function noteReplyEnded(
  store: EditorStore,
  { isAbort, isDisconnect, isError }: { isAbort: boolean; isDisconnect: boolean; isError: boolean }
): void {
  const attention = attentionOf(store)
  attention.waiting.clear()
  if (isAbort || isDisconnect || activeTab.value?.store === store) return
  attention.unseen = isError ? 'failed' : 'finished'
}

/** The agent of `store`'s document started or stopped waiting on a permission question. */
export function notePermission(store: EditorStore, { id, waiting }: PermissionNotice): void {
  const pending = attentionOf(store).waiting
  if (waiting) pending.add(id)
  else pending.delete(id)
}
