import { shallowReactive, toRaw } from 'vue'

import type { Editor } from '@open-pencil/core'

import { openChat } from '@/app/ai/chat/panel'
import type { EditorStore } from '@/app/editor/active-store'

/**
 * The layers each document's chat is asked to mention, until its own message field takes them. A
 * chat not set up yet has no field, and takes them once it is.
 */
const requests = shallowReactive(new WeakMap<Editor, readonly string[]>())

/** Opens the chat with the selected layers mentioned in the message being written. */
export function mentionSelectionInChat(store: EditorStore, mobile: boolean): void {
  openChat(store, mobile)
  requests.set(toRaw(store), [...store.state.selectedIds])
}

/** The layers `editor`'s message field is asked to mention, if any. */
export function requestedMention(editor: Editor): readonly string[] | undefined {
  return requests.get(toRaw(editor))
}

export function takeMentionRequest(editor: Editor): void {
  requests.delete(toRaw(editor))
}
