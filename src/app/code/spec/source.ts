import { countBy } from 'es-toolkit'
import { computed } from 'vue'

import { readSpecMarkdown, specBlockLines, specComponents } from '@open-pencil/core/specs'
import { specBlockLayers } from '@open-pencil/scene-graph/specs'
import { lookupVariable } from '@open-pencil/scene-graph/variables'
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

  /**
   * The spec's Markdown as last shown or applied from here, as the spec reads it back. What is
   * typed is kept as typed, so the Markdown the spec writes, such as blank lines it joins, is no
   * change from elsewhere.
   */
  let known: string | null = null

  /** The spec's Markdown now; null once no spec is selected. */
  async function current(): Promise<string | null> {
    const node = specId.value ? store.graph.getNode(specId.value) : undefined
    return node ? readSpecMarkdown(store.graph, node) : null
  }

  /** The spec's Markdown to show, which later changes are told apart from. */
  async function read(): Promise<string | null> {
    known = await current()
    return known
  }

  /**
   * The spec's Markdown where it changed since it was shown or applied here, on the canvas, by an
   * agent, or by a collaborator; null when it did not.
   */
  async function changedElsewhere(): Promise<string | null> {
    const markdown = await current()
    if (markdown === null || markdown === known) return null
    known = markdown
    return markdown
  }

  /** Draws the spec from `markdown`, its unchanged blocks keeping their layers. */
  async function apply(markdown: string): Promise<{ ok: true } | { ok: false; error: string }> {
    const id = specId.value
    if (!id) return { ok: true }
    try {
      await store.setSpecMarkdown(id, markdown, { coalesceKey })
      known = await current()
      return { ok: true }
    } catch (reason) {
      return { ok: false, error: errorMessage(reason) }
    }
  }

  /**
   * The lines of each block of `markdown` and the layer drawing it, once the spec is drawn from
   * exactly that Markdown; null when its blocks and the spec's do not pair one for one.
   */
  async function blockLinks(
    markdown: string
  ): Promise<{ firstLine: number; lastLine: number; nodeId: string }[] | null> {
    const lines = await specBlockLines(markdown)
    const spec = specId.value ? store.graph.getNode(specId.value) : undefined
    if (!spec) return null
    const layers = specBlockLayers(store.graph, spec)
    if (layers.length !== lines.length) return null
    return lines.map((block, index) => ({ ...block, nodeId: layers[index].layer.id }))
  }

  /**
   * The names the Markdown refers to, read when completion opens: each as a token or table names
   * it, a variable by its collection too and a collection by its ID where another shares its name.
   */
  function names() {
    const { graph } = store
    const collections = graph.getLiveCollections()
    const shared = countBy(collections, (collection) => collection.name)
    const collectionNames = new Map(collections.map((item) => [item.id, item.name]))
    return {
      components: specComponents(graph).map((component) => ({
        label: component.of,
        detail: component.name === component.of ? undefined : component.name
      })),
      variables: graph.getLiveVariables().map((variable) => {
        const collection = collectionNames.get(variable.collectionId)
        const unique = lookupVariable(graph, variable.name).kind === 'found'
        return {
          label: unique || !collection ? variable.name : `${collection}/${variable.name}`,
          detail: collection
        }
      }),
      collections: collections.map((collection) => ({
        label: shared[collection.name] === 1 ? collection.name : collection.id,
        detail: collection.name
      }))
    }
  }

  return { specId, begin, read, changedElsewhere, apply, blockLinks, names }
}
