import type { SceneNode } from '@open-pencil/scene-graph'
import { deleteKeepingUsedMainComponents } from '@open-pencil/scene-graph/instances'
import { minOf } from '@open-pencil/std/arrays'

import { canMakeBooleanSourceNode } from '#core/canvas/boolean'
import { flattenNodesToVectorProps } from '#core/canvas/flatten'
import { recordEdit } from '#core/editor/history/edit'
import type { EditorContext } from '#core/editor/types'

import { selectedNodesInSharedParent } from './selection'

/**
 * Figma's Flatten: the selected layers, which share a parent, become one vector in the lowest
 * one's place, named and styled as `flattenNodesToVectorProps` makes it. Undo puts them back.
 */
export function flattenSelected(ctx: EditorContext, selectedNodes: SceneNode[]) {
  const label = 'Flatten'
  const renderer = ctx.getRenderer()
  if (!renderer) return null

  const selection = selectedNodesInSharedParent(ctx, selectedNodes)
  if (!selection) return null
  const { topLevel, parentId, parent } = selection
  if (topLevel.some((node) => !canMakeBooleanSourceNode(node, ctx.graph))) return null

  const childIds = topLevel.map((node) => node.id)
  const firstIndex = minOf(childIds.map((id) => parent.childIds.indexOf(id)))
  const vectorProps = flattenNodesToVectorProps(renderer, ctx.graph, topLevel)
  if (!vectorProps) return null

  return recordEdit(ctx, { label, selection: 'restore' }, () => {
    const vector = ctx.graph.createNode('VECTOR', parentId, vectorProps)
    ctx.graph.insertChildAt(vector.id, parentId, firstIndex)
    deleteKeepingUsedMainComponents(ctx.graph, childIds)
    ctx.setSelectedIds(new Set([vector.id]))
    return vector.id
  })
}
