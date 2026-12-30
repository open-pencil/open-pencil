import { isEqual } from 'es-toolkit'

import type { SceneGraph, SceneNode } from '@open-pencil/scene-graph'
import type { Vector } from '@open-pencil/scene-graph/primitives'
import { isDesignSystemSpec, readSpecBlock, withDesignSystem } from '@open-pencil/scene-graph/specs'

import {
  assertPlacementDestination,
  PlacementDestinationError,
  showsPlacementDestination,
  type PlacementDestination
} from '#core/editor/clipboard/paste/destination'
import { layerEditRefusal } from '#core/editor/read-only'
import type { EditorContext } from '#core/editor/types'
import { discardDuplicates, pushCreatedSubtreesUndo } from '#core/editor/undo'
import { resolveEditorProfile } from '#core/editor/views'
import { designSpecMarkdown } from '#core/io/formats/design-md/live'
import {
  appendSpecBlock,
  assertSpecMarkdownLength,
  blockLayerMarkdown,
  createSpecNode,
  parseSpecBlocks,
  queueSpecBlocks,
  readSpecMarkdown,
  recordBlockMarkdown,
  redrawSpecBlock,
  rebaseEdit,
  specBlockOf,
  specBlockState
} from '#core/specs'

import { recordEditAsync } from './history/edit'

/** The heading a new spec starts with, selected so typing replaces it. */
const NEW_SPEC_TITLE = 'Untitled'

/** The text fields a prose or code block's Markdown is written from. */
const TEXT_FIELDS: ReadonlySet<string> = new Set(['text', 'styleRuns', 'textParagraphs'])

/** Whether `changes` to a layer in a block can change the Markdown the block writes. */
function changesMarkdown(block: SceneNode, changes: object): boolean {
  const fields = Object.keys(changes)
  // An instance's Markdown is written from all it sets; the record itself is plugin data.
  if (readSpecBlock(block)?.kind === 'instance')
    return fields.some((field) => field !== 'pluginData')
  return fields.some((field) => TEXT_FIELDS.has(field))
}

/**
 * Keeps the Markdown each spec block records in step with what it shows, for readers that cannot
 * wait for Comark, such as design JSX export and the clipboard. Whenever a block's text, or an
 * instance block's variant, properties, or overrides, change, by editing, undo and redo, a
 * script, or a collaborator, Comark writes the block's Markdown again and the block records it. The record is derived from the text, so it is written outside every edit
 * and takes no undo step of its own: undo restores a text with the Markdown it had.
 */
export function createSpecMarkdownRecorder(ctx: EditorContext) {
  const pending = new Set<string>()
  /** Blocks a collaborator's change reached, drawn again from their merged Markdown. */
  const merged = new Set<string>()
  /** Blocks whose typing Comark is still writing, by how many passes are writing it. */
  const recording = new Map<string, number>()
  /** Blocks a collaborator's change reached while their own typing was still being recorded. */
  const waiting = new Set<string>()
  /**
   * The Markdown each block's unrecorded typing started from, which a collaborator's change that
   * arrives before it is recorded is merged against.
   */
  const bases = new Map<string, string>()

  async function record(layerId: string) {
    const graph = ctx.graph
    const layer = graph.getNode(layerId)
    if (!layer) return
    recording.set(layerId, (recording.get(layerId) ?? 0) + 1)
    try {
      const shown = specBlockState(graph, layer)
      const base = bases.get(layerId) ?? readSpecBlock(layer)?.source ?? ''
      const typed = await blockLayerMarkdown(graph, layer)
      const current = graph.getNode(layerId)
      // A block changed again meanwhile was scheduled again, and that pass records it.
      if (ctx.graph !== graph || !current || !isEqual(specBlockState(graph, current), shown)) return
      // A collaborator's typing that arrived meanwhile stays: the typing here is made again on it,
      // and the block draws both once this pass ends.
      const arrived = readSpecBlock(current)?.source ?? base
      const source = rebaseEdit(base, typed, arrived)
      graph.runOutsideEdits(() => recordBlockMarkdown(graph, current, source))
      bases.delete(layerId)
      if (source !== typed) waiting.add(layerId)
    } finally {
      const left = (recording.get(layerId) ?? 1) - 1
      if (left > 0) recording.set(layerId, left)
      else recording.delete(layerId)
      if (left === 0 && waiting.delete(layerId)) schedule(merged, layerId)
    }
  }

  /** Whether typing in the block is still to be recorded, which a redraw would draw over. */
  function typing(layerId: string): boolean {
    return pending.has(layerId) || recording.has(layerId)
  }

  /**
   * A collaborator's change brings the block's Markdown, merged character by character with this
   * peer's, so the block is drawn from it rather than recording its text over it. Typing here
   * that is not recorded yet is recorded first, and the block is drawn after it.
   */
  async function redraw(layerId: string) {
    const graph = ctx.graph
    const layer = graph.getNode(layerId)
    if (!layer) return
    if (typing(layerId)) {
      waiting.add(layerId)
      return
    }
    const shown = specBlockState(graph, layer)
    const changed = await redrawSpecBlock(graph, layer, (draw) => {
      const current = graph.getNode(layerId)
      if (typing(layerId) || !current || !isEqual(specBlockState(graph, current), shown)) {
        waiting.add(layerId)
        return
      }
      graph.runOutsideEdits(draw)
    })
    if (!changed || ctx.graph !== graph) return
    if (layer.parentId) ctx.runLayoutForNode(layer.parentId)
    ctx.requestRender()
  }

  function flush() {
    const ids = [...pending]
    const fromPeers = [...merged]
    pending.clear()
    merged.clear()
    for (const id of ids) void record(id)
    for (const id of fromPeers) void redraw(id)
  }

  function schedule(into: Set<string>, layerId: string) {
    if (pending.size === 0 && merged.size === 0) queueMicrotask(flush)
    into.add(layerId)
  }

  ctx.onEditorEvent('node:updated', (id, changes) => {
    const node = ctx.graph.getNode(id)
    const found = node && specBlockOf(ctx.graph, node)
    if (!found) return
    const peer = ctx.graph.isApplyingPeerChanges
    if (!peer && !changesMarkdown(found.layer, changes)) return
    // Typing starts from the Markdown the block records now, before any collaborator changes it.
    if (!peer && !bases.has(found.layer.id))
      bases.set(found.layer.id, readSpecBlock(found.layer)?.source ?? '')
    schedule(peer ? merged : pending, found.layer.id)
  })
}

/** Spec commands: placing a new spec and replacing its Markdown. */
/** How a spec placed from Markdown is named and kept. */
export interface PlacedSpec {
  name?: string
  /** A DESIGN.md: its front matter and the document's variables and text styles kept in step. */
  designSystem?: boolean
}

export function createSpecActions(
  ctx: EditorContext,
  sync: { syncSpecTokens: (specId: string) => void }
) {
  /**
   * Places a spec with its top-left at `position`, in `parentId`'s coordinates, starting with
   * a heading, and selects it. Returns the spec and its heading, which a caller types into.
   */
  function createSpec(
    parentId: string,
    position: Vector
  ): { spec: SceneNode; title: SceneNode | null } {
    const previousSelection = new Set(ctx.state.selectedIds)
    const spec = createSpecNode(ctx.graph, parentId, {
      x: Math.round(position.x),
      y: Math.round(position.y)
    })
    const title = appendSpecBlock(ctx.graph, spec, {
      kind: 'heading',
      source: `# ${NEW_SPEC_TITLE}`,
      node: ['h1', {}, NEW_SPEC_TITLE]
    })
    ctx.runLayoutForNode(spec.id)
    pushCreatedSubtreesUndo(ctx, 'Create spec', [spec.id], previousSelection)
    ctx.setSelectedIds(new Set([spec.id]))
    ctx.requestRender()
    return { spec, title }
  }

  /**
   * Refuses an edit that resumed after the document became read-only or was replaced while it
   * waited for Comark; thrown inside the edit, it rolls back what it drew.
   */
  function assertStillEditable(graph: SceneGraph) {
    if (ctx.graph !== graph) throw new Error('The document is no longer open')
    const refused = layerEditRefusal(resolveEditorProfile(ctx.state))
    if (refused) throw refused
  }

  /**
   * Replaces the spec `id`'s Markdown and redraws its blocks, as one undo step; calls that share a
   * `coalesceKey`, as a source editor's while someone types, make one step together.
   */
  async function setSpecMarkdown(
    id: string,
    markdown: string,
    { coalesceKey }: { coalesceKey?: string } = {}
  ): Promise<void> {
    const graph = ctx.graph
    if (graph.getNode(id)?.type !== 'SPEC') return
    // Comark reads the Markdown before the edit opens, so nothing the person does meanwhile
    // joins its step.
    assertSpecMarkdownLength(markdown)
    const blocks = await parseSpecBlocks(markdown)
    assertStillEditable(graph)
    await recordEditAsync(ctx, { label: 'Edit spec', coalesceKey }, async () => {
      await queueSpecBlocks(graph, id, blocks)
      assertStillEditable(graph)
      ctx.runLayoutForNode(id)
    })
    ctx.requestRender()
  }

  /** Validate the captured placement and remember the selection before drawing any blocks. */
  function startSpecPlacement(
    graph: SceneGraph,
    parentId: string,
    destination?: PlacementDestination
  ) {
    assertStillEditable(graph)
    if (destination) assertPlacementDestination(ctx, destination)
    // The frame may have been deleted while Comark read the Markdown.
    if (!graph.getNode(parentId)) throw new PlacementDestinationError()
    const pageId = destination?.pageId ?? ctx.state.currentPageId
    const previousSelection = new Set(
      destination && !showsPlacementDestination(ctx, destination)
        ? destination.selection
        : ctx.state.selectedIds
    )
    return { pageId, previousSelection }
  }

  /**
   * Places a spec of `markdown` with its top-left at `position`, in `parentId`'s coordinates,
   * named `name`, as one undo step, and selects it: what dropping a Markdown file does.
   */
  async function placeSpecMarkdown(
    parent: string | PlacementDestination,
    position: Vector,
    markdown: string,
    { name, designSystem = false }: PlacedSpec = {}
  ): Promise<SceneNode> {
    // Comark reads the Markdown before the edit opens, so nothing the person does meanwhile
    // joins its step.
    const graph = ctx.graph
    const destination = typeof parent === 'string' ? undefined : parent
    const parentId = typeof parent === 'string' ? parent : parent.parentId
    assertSpecMarkdownLength(markdown)
    // A DESIGN.md spec keeps its tokens in its front matter.
    const blocks = await parseSpecBlocks(
      designSystem ? await designSpecMarkdown(graph, markdown, name ?? 'Design') : markdown
    )
    const { pageId, previousSelection } = startSpecPlacement(graph, parentId, destination)
    // Blocks can await fonts. Record and roll back only this subtree so a frame moved in the
    // meantime keeps its new location and the move keeps its own undo step.
    const close = ctx.undo.openEdit()
    const existing = new Set(graph.nodes.keys())
    /** What the placement drew, without layers someone moved into the spec meanwhile. */
    const drawnIn = (specId: string) =>
      new Set(
        [specId, ...graph.flattenTree(specId).map(({ node }) => node.id)].filter(
          (id) => !existing.has(id)
        )
      )
    let spec: SceneNode | undefined
    let placed = false
    try {
      spec = createSpecNode(graph, parentId, {
        x: Math.round(position.x),
        y: Math.round(position.y),
        ...(name ? { name } : {})
      })
      if (designSystem) graph.updateNode(spec.id, { pluginData: withDesignSystem(spec, true) })
      await queueSpecBlocks(graph, spec.id, blocks)
      assertStillEditable(graph)
      if (destination) assertPlacementDestination(ctx, destination)
      if (graph.getNode(spec.id)?.parentId !== parentId) throw new PlacementDestinationError()
      ctx.runLayoutForNode(spec.id)
      pushCreatedSubtreesUndo(
        ctx,
        'Place spec',
        [spec.id],
        previousSelection,
        undefined,
        drawnIn(spec.id),
        destination?.rootId,
        {
          ownStep: true,
          pageId
        }
      )
      placed = true
      if (!destination || showsPlacementDestination(ctx, destination)) {
        ctx.setSelectedIds(new Set([spec.id]))
      }
      ctx.requestRender()
      return spec
    } finally {
      try {
        if (!placed && spec) discardDuplicates(graph, [spec.id], drawnIn(spec.id))
      } finally {
        close()
        if (!placed) ctx.undo.discardEdit()
      }
    }
  }

  /**
   * Makes the spec `id` a DESIGN.md, or a spec like any other, as one undo step. Made one, its
   * Markdown is kept as `designSpecMarkdown` keeps it; turned off, its front matter stays as it is
   * and no longer follows the tokens.
   */
  async function setSpecDesignSystem(id: string, on: boolean): Promise<void> {
    const graph = ctx.graph
    const spec = graph.getNode(id)
    if (spec?.type !== 'SPEC' || isDesignSystemSpec(spec) === on) return
    // Made a DESIGN.md, the spec keeps its tokens in its front matter, which follows the document.
    const markdown = await readSpecMarkdown(graph, spec)
    const designed = on ? await designSpecMarkdown(graph, markdown, spec.name) : markdown
    const blocks = designed === markdown ? null : await parseSpecBlocks(designed)
    assertStillEditable(graph)
    await recordEditAsync(
      ctx,
      { label: on ? 'Make DESIGN.md' : 'Stop DESIGN.md', selection: 'keep' },
      async () => {
        const current = graph.getNode(id)
        if (!current) return
        graph.updateNode(id, { pluginData: withDesignSystem(current, on) })
        if (blocks) await queueSpecBlocks(graph, id, blocks)
        assertStillEditable(graph)
        ctx.runLayoutForNode(id)
      }
    )
    if (on) sync.syncSpecTokens(id)
    ctx.requestRender()
  }

  return { createSpec, setSpecMarkdown, placeSpecMarkdown, setSpecDesignSystem }
}
