import type { SceneGraph, SceneNode } from '@open-pencil/scene-graph'
import { copyFills } from '@open-pencil/scene-graph/copy'
import {
  fitEnclosingGroups,
  type GroupFit,
  type GroupFitOptions
} from '@open-pencil/scene-graph/group-bounds'

import { canMakeBooleanSourceNode, groupFitOptions } from '#core/canvas/boolean'
import { recordEdit } from '#core/editor/history/edit'
import { newLayerDefaults } from '#core/editor/shapes/defaults'
import type { EditorContext } from '#core/editor/types'

import { canvasWrapIndex, inStackOrder, wrapNodes } from './container-wrap'
import { selectedNodesInSharedParent } from './selection'

export type BooleanOperation = 'UNION' | 'SUBTRACT' | 'INTERSECT' | 'EXCLUDE'

/**
 * Wraps sibling layers in a boolean operation named after it, as Figma names one from the canvas
 * and from the plugin API. Shared by the editor command and the plugin API; `props` gives the look.
 * Returns the refit of the boolean and the groups around it too, so undo can reverse it.
 */
export function createBooleanOperation(
  graph: SceneGraph,
  nodes: readonly SceneNode[],
  parentId: string,
  operation: BooleanOperation,
  index: number | undefined,
  props: Partial<SceneNode> = {},
  fitOptions: GroupFitOptions = {}
): { node: SceneNode; fit: GroupFit | null } {
  const node = wrapNodes(graph, 'BOOLEAN_OPERATION', nodes, parentId, index, {
    name: operationLabel(operation),
    booleanOperation: operation,
    ...props
  })
  // Figma sizes a boolean to its result, and the groups around it follow.
  const fit = fitEnclosingGroups(graph, [node.id], fitOptions)
  return { node, fit }
}

/**
 * Paints of a new boolean operation, listed bottom to top. From the canvas Figma fills it like its
 * topmost operand, or like the base for Subtract, without strokes; from the plugin API it gets the
 * default shape grey.
 */
export function booleanOperationPaints(
  operation: BooleanOperation,
  nodes: readonly SceneNode[],
  style: 'canvas' | 'script'
): Partial<SceneNode> {
  if (style === 'script') return { fills: newLayerDefaults('RECTANGLE').fills, strokes: [] }
  const source = operation === 'SUBTRACT' ? nodes.at(0) : nodes.at(-1)
  return { fills: copyFills(source?.fills ?? []), strokes: [] }
}

export function booleanOperationSelected(
  ctx: EditorContext,
  selectedNodes: SceneNode[],
  operation: BooleanOperation
) {
  const selection = selectedNodesInSharedParent(ctx, selectedNodes)
  if (!selection || selection.topLevel.length < 2) return null
  const { parentId, parent } = selection
  if (selection.topLevel.some((node) => !canMakeBooleanSourceNode(node, ctx.graph))) return null

  const operands = inStackOrder(ctx.graph, selection.topLevel, parentId)
  const index = canvasWrapIndex(parent, operands)
  return recordEdit(ctx, { label: operationLabel(operation), selection: 'restore' }, () => {
    const { node } = createBooleanOperation(
      ctx.graph,
      operands,
      parentId,
      operation,
      index,
      booleanOperationPaints(operation, operands, 'canvas'),
      groupFitOptions(ctx.getRenderer(), ctx.graph)
    )
    ctx.setSelectedIds(new Set([node.id]))
    return node.id
  })
}

function operationLabel(operation: BooleanOperation) {
  switch (operation) {
    case 'UNION':
      return 'Union'
    case 'SUBTRACT':
      return 'Subtract'
    case 'INTERSECT':
      return 'Intersect'
    case 'EXCLUDE':
      return 'Exclude'
    default: {
      const exhaustive: never = operation
      return exhaustive
    }
  }
}
