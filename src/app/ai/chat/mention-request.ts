import { shallowRef, toRaw } from 'vue'

import type { Editor } from '@open-pencil/core'

import { openChat } from '@/app/ai/chat/panel'
import type { EditorStore } from '@/app/editor/active-store'

/**
 * The layers a document's chat is asked to mention, until its message field takes the request.
 * Each open document has a field of its own.
 */
const request = shallowRef<{ editor: Editor; nodeIds: readonly string[] } | null>(null)

/** Opens the chat with the selected layers mentioned in the message being written. */
export function mentionSelectionInChat(store: EditorStore, mobile: boolean): void {
  openChat(store, mobile)
  request.value = { editor: store, nodeIds: [...store.state.selectedIds] }
}

/** The layers `editor`'s message field is asked to mention, or null when it is asked nothing. */
export function requestedMention(editor: Editor): readonly string[] | null {
  const asked = request.value
  return asked && toRaw(asked.editor) === toRaw(editor) ? asked.nodeIds : null
}

export function takeMentionRequest(): void {
  request.value = null
}
