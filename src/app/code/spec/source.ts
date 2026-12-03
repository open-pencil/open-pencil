import { computed } from 'vue'

import { readSpecMarkdown, specComponents } from '@open-pencil/core/specs'
import { errorMessage } from '@open-pencil/std/errors'

import type { EditorStore } from '@/app/editor/active-store'

/**
 * The selected spec's Markdown as the Code panel edits it: read from the spec, applied back as
 * it is typed, every application of one session joining one undo step, and the document's names
 * the editor completes.
 */
export function useSpecSource(store: EditorStore) {
  /** The spec selected alone, whose Markdown the panel shows; null for any other selection. */
  const specId = computed(() => {
    void store.state.sceneVersion
    const ids = [...store.state.selectedIds]
    if (ids.length !== 1) return null
    return store.graph.getNode(ids[0])?.type === 'SPEC' ? ids[0] : null
  })

  let sessions = 0
  let coalesceKey = ''

  /** Starts a session: what is typed from now on is one undo step, until another begins. */
  function begin() {
    coalesceKey = `spec-markdown:${++sessions}`
  }

  /** The spec's Markdown now; null once no spec is selected. */
  async function read(): Promise<string | null> {
    const node = specId.value ? store.graph.getNode(specId.value) : undefined
    return node ? readSpecMarkdown(store.graph, node) : null
  }

  /** Draws the spec from `markdown`, its unchanged blocks keeping their layers. */
  async function apply(markdown: string): Promise<{ ok: true } | { ok: false; error: string }> {
    const id = specId.value
    if (!id) return { ok: true }
    try {
      await store.setSpecMarkdown(id, markdown, { coalesceKey })
      return { ok: true }
    } catch (reason) {
      return { ok: false, error: errorMessage(reason) }
    }
  }

  /** The names the Markdown refers to, read when completion opens. */
  function names() {
    return {
      components: specComponents(store.graph).map((component) => ({
        label: component.of,
        detail: component.name === component.of ? undefined : component.name
      }))
    }
  }

  return { specId, begin, read, apply, names }
}
