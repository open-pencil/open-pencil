import { shallowReactive, toRaw } from 'vue'

import type { Editor } from '@open-pencil/core'
import type { SceneGraph } from '@open-pencil/scene-graph'

import { openChat } from '@/app/ai/chat/panel'
import type { EditorStore } from '@/app/editor/active-store'

/**
 * The layers each document's chat is asked to mention, until its own message field takes them. A
 * chat not set up yet has no field, and takes them once it is. Each request keeps the graph its
 * layers are in, as opening another file in the tab replaces it and its layers with it.
 */
const requests = shallowReactive(
  new WeakMap<Editor, { graph: SceneGraph; nodeIds: readonly string[] }>()
)

/** Opens the chat with the selected layers mentioned in the message being written. */
export function mentionSelectionInChat(store: EditorStore, mobile: boolean): void {
  openChat(store, mobile)
  requests.set(toRaw(store), { graph: store.graph, nodeIds: [...store.state.selectedIds] })
}

/**
 * The layers `editor`'s message field is asked to mention, if any. A request made for a document
 * the tab no longer shows is dropped.
 */
export function requestedMention(editor: Editor): readonly string[] | undefined {
  const request = requests.get(toRaw(editor))
  if (!request) return undefined
  if (request.graph === editor.graph) return request.nodeIds
  requests.delete(toRaw(editor))
  return undefined
}

export function takeMentionRequest(editor: Editor): void {
  requests.delete(toRaw(editor))
}
