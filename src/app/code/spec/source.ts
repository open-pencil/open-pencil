import { countBy } from 'es-toolkit'
import { computed } from 'vue'

import {
  readSpecMarkdown,
  rebaseEdit,
  specBlockLines,
  specComponents
} from '@open-pencil/core/specs'
import { specBlockLayers } from '@open-pencil/scene-graph/specs'
import { lookupVariable } from '@open-pencil/scene-graph/variables'
import { errorMessage } from '@open-pencil/std/errors'

import type { EditorStore } from '@/app/editor/active-store'

/**
 * Sessions started so far, for the editor's lifetime: a Code panel mounted again starts a new
 * one, so its first edit never joins an undo step a closed panel left.
 */
let sessions = 0

/** The spec a session edits, and the key its edits share to make one undo step. */
interface SpecSession {
  specId: string
  coalesceKey: string
}

/** The spec's Markdown and the spec it was read from, for a caller to drop if it is stale. */
export interface SpecMarkdownRead {
  specId: string
  markdown: string
}

/**
 * The selected spec's Markdown as the Code panel edits it: read from the spec, applied back to
 * the spec it was typed for as it is typed, every application of one session joining one undo
 * step, and the document's names the editor completes.
 */
export function useSpecSource(store: EditorStore) {
  /** The spec selected alone, whose Markdown the panel shows; null for any other selection. */
  const specId = computed(() => {
    void store.state.sceneVersion
    const ids = [...store.state.selectedIds]
    if (ids.length !== 1) return null
    return store.graph.getNode(ids[0])?.type === 'SPEC' ? ids[0] : null
  })

  let session: SpecSession | null = null

  /**
   * The spec's Markdown as last shown or applied from here, as the spec reads it back. What is
   * typed is kept as typed, so the Markdown the spec writes, such as blank lines it joins, is no
   * change from elsewhere.
   */
  let known: string | null = null

  /**
   * Starts a session on the selected spec: what is typed from now on goes to that spec as one
   * undo step, until another session begins.
   */
  function begin() {
    known = null
    session = specId.value
      ? { specId: specId.value, coalesceKey: `spec-markdown:${++sessions}` }
      : null
  }

  /** Whether `read` came from the spec the session edits, so it may be shown. */
  function isCurrent(read: SpecMarkdownRead): boolean {
    return session?.specId === read.specId
  }

  /** The session's spec's Markdown now; null without a session or once the spec is gone. */
  async function current(): Promise<SpecMarkdownRead | null> {
    const id = session?.specId
    const node = id ? store.graph.getNode(id) : undefined
    if (!id || !node) return null
    return { specId: id, markdown: await readSpecMarkdown(store.graph, node) }
  }

  /** The spec's Markdown to show, which later changes are told apart from. */
  async function read(): Promise<SpecMarkdownRead | null> {
    const markdown = await current()
    if (markdown && isCurrent(markdown)) known = markdown.markdown
    return markdown
  }

  /**
   * The spec's Markdown where it changed since it was shown or applied here, on the canvas, by an
   * agent, or by a collaborator; null when it did not.
   */
  async function changedElsewhere(): Promise<SpecMarkdownRead | null> {
    const markdown = await current()
    if (!markdown || !isCurrent(markdown) || markdown.markdown === known) return null
    known = markdown.markdown
    return markdown
  }

  /**
   * Draws the session's spec from `markdown`, its unchanged blocks keeping their layers: the
   * spec it was typed for, whatever is selected by the time it applies. A change made elsewhere
   * since the editor last saw the spec, such as a collaborator's edit of another block, is kept:
   * what was typed is made again on top of it, and the Markdown drawn is returned to show.
   */
  async function apply(
    markdown: string
  ): Promise<{ ok: true; markdown: string } | { ok: false; error: string }> {
    const target = session
    if (!target) return { ok: true, markdown }
    try {
      const now = await current()
      const base = known
      const merged =
        now && base !== null && now.markdown !== base
          ? rebaseEdit(base, markdown, now.markdown)
          : markdown
      await store.setSpecMarkdown(target.specId, merged, { coalesceKey: target.coalesceKey })
      if (session === target) known = (await current())?.markdown ?? null
      return { ok: true, markdown: merged }
    } catch (reason) {
      return { ok: false, error: errorMessage(reason) }
    }
  }

  /**
   * The lines of each block of `markdown` and the layer drawing it, once the session's spec is
   * drawn from exactly that Markdown; null when its blocks and the spec's do not pair one for one.
   */
  async function blockLinks(
    markdown: string
  ): Promise<{ firstLine: number; lastLine: number; nodeId: string }[] | null> {
    const lines = await specBlockLines(markdown)
    const spec = session ? store.graph.getNode(session.specId) : undefined
    if (!spec) return null
    const layers = specBlockLayers(store.graph, spec)
    if (layers.length !== lines.length) return null
    return lines.map((block, index) => ({ ...block, nodeId: layers[index].layer.id }))
  }

  /**
   * The names the Markdown refers to, read when completion opens, each as a token or table names
   * it so that it reads back: a variable whose name another shares by its collection, and a
   * collection whose name another shares by its ID.
   */
  function names() {
    const { graph } = store
    const collections = graph.getLiveCollections()
    const shared = countBy(collections, (collection) => collection.name)
    const collectionRef = new Map(
      collections.map((item) => [item.id, shared[item.name] === 1 ? item.name : item.id])
    )
    return {
      components: specComponents(graph).map((component) => ({
        label: component.of,
        detail: component.name === component.of ? undefined : component.name
      })),
      variables: graph.getLiveVariables().map((variable) => {
        const collection = graph.variableCollections.get(variable.collectionId)
        const unique = lookupVariable(graph, variable.name).kind === 'found'
        const prefix = collectionRef.get(variable.collectionId)
        return {
          label: unique || !prefix ? variable.name : `${prefix}/${variable.name}`,
          detail: collection?.name
        }
      }),
      collections: collections.map((collection) => ({
        label: collectionRef.get(collection.id) ?? collection.id,
        detail: collection.name
      }))
    }
  }

  return { specId, begin, isCurrent, read, changedElsewhere, apply, blockLinks, names }
}
