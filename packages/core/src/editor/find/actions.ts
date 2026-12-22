import { groupBy, partition } from 'es-toolkit/array'

import { findInstanceAncestor } from '@open-pencil/scene-graph/instances'

import type { TextMatchOverlay } from '#core/canvas/text-matches/types'
import { getNodeEditCapability } from '#core/editor/capabilities'
import type { NodeActions } from '#core/editor/nodes/actions'
import { followTextChange } from '#core/editor/text/follow'
import { isPathTextEditable } from '#core/editor/text/path-edit'
import type { EditorContext } from '#core/editor/types'

import { replacedText, type TextReplaceOptions } from './replacement'
import type { FindMatch } from './search'

const REPLACE_TEXT_LABEL = 'Replace text'

export function createFindActions(
  ctx: EditorContext,
  nodes: Pick<NodeActions, 'updateNodeWithUndo' | 'unbindVariable'>,
  flushComponentSync: () => void
) {
  /** Marks text matches on the canvas, or clears the marks with null. */
  function setTextMatches(overlay: TextMatchOverlay | null) {
    if (ctx.state.textMatches === overlay) return
    ctx.state.textMatches = overlay
    ctx.requestRepaint()
  }

  function replaceInLayer(
    nodeId: string,
    matches: readonly FindMatch[],
    replacement: string,
    options: TextReplaceOptions
  ) {
    const node = ctx.graph.getNode(nodeId)
    // An instance may have taken its main component's new text by now.
    if (!node || node.text !== matches[0].text) return
    if (!getNodeEditCapability(ctx.graph, nodeId).editable || !isPathTextEditable(node)) return
    const content = replacedText(node, matches, replacement, options)
    if (content.text === node.text) return
    nodes.updateNodeWithUndo(nodeId, content, REPLACE_TEXT_LABEL)
    followTextChange(ctx, nodeId, content.text, nodes.unbindVariable)
  }

  /**
   * Replaces the matches in text as one undo step and returns how many it replaced. Main components
   * go first and reach their instances, so a layer that only shows its component's text follows it
   * rather than taking an override; one with text of its own is replaced there.
   */
  function replaceTextMatches(
    matches: readonly FindMatch[],
    replacement: string,
    options: TextReplaceOptions
  ): number {
    const textOf = (nodeId: string) => ctx.graph.getNode(nodeId)?.text
    // Text changed since the search has no match at these places.
    const inText = matches.filter((match) => match.field === 'text')
    const layers = Object.entries(groupBy(inText, (match) => match.nodeId)).filter(
      ([nodeId, [match]]) => textOf(nodeId) === match.text
    )
    const [inInstances, own] = partition(
      layers,
      ([nodeId]) => findInstanceAncestor(ctx.graph, nodeId) !== undefined
    )
    ctx.undo.runBatch(REPLACE_TEXT_LABEL, () => {
      for (const [nodeId, found] of own) replaceInLayer(nodeId, found, replacement, options)
      if (inInstances.length > 0) flushComponentSync()
      for (const [nodeId, found] of inInstances) replaceInLayer(nodeId, found, replacement, options)
    })
    let replaced = 0
    for (const [nodeId, found] of layers) {
      if (textOf(nodeId) !== found[0].text) replaced += found.length
    }
    return replaced
  }

  return { setTextMatches, replaceTextMatches }
}
