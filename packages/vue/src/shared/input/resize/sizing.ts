import { pick } from 'es-toolkit'

import type { SceneGraph, SceneNode } from '@open-pencil/scene-graph'
import {
  axisSizing,
  axisSizingUpdates,
  relativeSizeField,
  type LayoutSizingAxis
} from '@open-pencil/scene-graph/layout'
import type { Rect } from '@open-pencil/scene-graph/primitives'

const SIZING_FIELDS = [
  'primaryAxisSizing',
  'counterAxisSizing',
  'layoutGrow',
  'layoutAlignSelf',
  'relativeWidth',
  'relativeHeight'
] as const satisfies readonly (keyof SceneNode)[]

export type LayerSizing = Pick<SceneNode, (typeof SIZING_FIELDS)[number]>

const AXES: readonly ['width' | 'height', LayoutSizingAxis][] = [
  ['width', 'HORIZONTAL'],
  ['height', 'VERTICAL']
]

export function layerSizing(node: SceneNode): LayerSizing {
  return pick(node, SIZING_FIELDS)
}

/**
 * The sizing a handle drag leaves the layer with, as Figma sets it: an axis the drag resized stops
 * hugging, filling, or following its relative size and becomes fixed, so layout keeps the dragged
 * size, while an axis it left alone keeps its sizing. Text hugs by its auto-resize, which a drag
 * sets elsewhere, so a text axis only lets go of its relative size.
 */
export function draggedSizing(
  graph: SceneGraph,
  node: SceneNode,
  original: LayerSizing,
  origRect: Rect,
  rect: Rect
): LayerSizing {
  const sizing = { ...original }
  const base = { ...node, ...original }
  for (const [dimension, axis] of AXES) {
    if (rect[dimension] === origRect[dimension]) continue
    if (node.type === 'TEXT') {
      sizing[relativeSizeField(axis)] = null
      continue
    }
    if (axisSizing(graph, base, axis) === 'FIXED') continue
    Object.assign(sizing, pick(axisSizingUpdates(graph, base, axis, 'FIXED'), SIZING_FIELDS))
  }
  return sizing
}
