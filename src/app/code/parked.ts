import type { EditorStore } from '@/app/editor/active-store'

import type { CodeSource } from './templates'

/**
 * What a document's code panel held when its tab went to the back: the language it showed, and
 * code typed that the canvas does not show yet, such as code that does not compile or Markdown a
 * spec refused. The panel takes it back when the tab returns to the same selection.
 */
export interface ParkedCode {
  source: CodeSource
  /** Absent when everything typed reached the canvas, which the code is then generated from. */
  unapplied?: {
    draft: string
    /** The selection it was written for; another one gets its own code instead. */
    selection: string
    /** Markdown its spec refused, which the panel keeps until an edit applies. */
    held: boolean
  }
}

const parked = new WeakMap<EditorStore, ParkedCode>()

export function parkCode(store: EditorStore, code: ParkedCode): void {
  parked.set(store, code)
}

/** What the panel of `store`'s tab left, once; null when it left nothing. */
export function takeParkedCode(store: EditorStore): ParkedCode | null {
  const code = parked.get(store) ?? null
  parked.delete(store)
  return code
}
