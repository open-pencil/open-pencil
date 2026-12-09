import { isEqual } from 'es-toolkit'

import { SceneGraph, type DocumentKind, type EnabledLibraryBinding } from '@open-pencil/scene-graph'
import { createSlide, createSlideGrid, createSlideRow } from '@open-pencil/scene-graph/slides'
import { createSprite } from '@open-pencil/scene-graph/sprite'

import { BOARD_PAGE_BACKGROUND, type InterfaceTheme } from '#core/constants'
import { offeredTool } from '#core/editor/views'
import { setDefaultPageBackground, setPageBackgrounds } from '#core/figma-api/page-backgrounds'

import type { EditorContext } from './types'

/**
 * An empty document of this kind: a design starts on Figma's page for the interface theme it is
 * made in, a board on FigJam's light page, a deck on a design's page with one slide, and pixel art
 * on a design's page with an empty sprite.
 */
export function createDocumentGraph(kind: DocumentKind, theme: InterfaceTheme): SceneGraph {
  const graph = new SceneGraph()
  graph.documentKind = kind
  const [page] = graph.getPages()
  if (kind === 'slides') {
    const row = createSlideRow(graph, createSlideGrid(graph, page.id).id)
    // Slides are named by their numbers, as the deck renumbers them after every change.
    graph.updateNode(createSlide(graph, row.id).id, { name: '1' })
  }
  if (kind === 'pixel') createSprite(graph, page.id)
  if (kind !== 'board') {
    setDefaultPageBackground(graph, page, theme)
  } else {
    setPageBackgrounds(graph, page, [
      {
        type: 'SOLID',
        color: BOARD_PAGE_BACKGROUND,
        opacity: 1,
        visible: true,
        blendMode: 'NORMAL'
      }
    ])
  }
  return graph
}

export function createDocumentSettingsActions(ctx: EditorContext) {
  /**
   * Changes which library revisions the document uses, and announces it when anything changed,
   * so what follows the document, such as a collaboration room, hears of it.
   */
  function updateEnabledLibraries<T>(
    change: (bindings: Map<string, EnabledLibraryBinding>) => T
  ): T {
    const before = structuredClone(ctx.graph.enabledLibraries)
    const result = change(ctx.graph.enabledLibraries)
    if (!isEqual(before, ctx.graph.enabledLibraries)) {
      ctx.emitEditorEvent('document:libraries-changed')
    }
    return result
  }

  /**
   * Announces libraries, a color space, and a kind written to the graph from elsewhere, as a
   * collaboration room writes its peers' settings, and draws the document again. It changes
   * nothing in the document itself, so a read-only document offers it, as it does
   * `refreshVariables`.
   */
  function refreshDocumentSettings() {
    ctx.emitEditorEvent('document:libraries-changed')
    ctx.emitEditorEvent('document:color-space-changed', ctx.graph.documentColorSpace)
    if (ctx.state.documentKind !== ctx.graph.documentKind) showDocumentKind()
    ctx.requestRender()
  }

  /** Shows the graph's kind in the editor: its tools, and Move for a tool the kind does not offer. */
  function showDocumentKind() {
    ctx.state.documentKind = ctx.graph.documentKind
    ctx.setActiveTool(offeredTool(ctx.state, ctx.state.activeTool))
    ctx.emitEditorEvent('document:kind-changed', ctx.graph.documentKind)
  }

  /**
   * Makes the document a design or a board, which decides the tools, keys, and grid the editor
   * offers; a tool the new kind does not offer gives way to Move.
   */
  function setDocumentKind(kind: DocumentKind) {
    if (ctx.graph.documentKind === kind) return
    ctx.graph.documentKind = kind
    showDocumentKind()
    ctx.requestRender()
  }

  return { updateEnabledLibraries, refreshDocumentSettings, setDocumentKind }
}
