import { pick } from 'es-toolkit/object'

import type { SceneGraph, SceneNode } from '@open-pencil/scene-graph'
import type { AnimatedLayer, MotionTransform } from '@open-pencil/scene-graph/motion'

import { extractExportGraph } from '#core/io/subgraph'
import { layOutScopesOnce } from '#core/layout'

/** The fields a track animates that lay out the layers around and inside the layer. */
const LAYOUT_FIELDS = [
  'width',
  'height',
  'itemSpacing',
  'counterAxisSpacing',
  'paddingLeft',
  'paddingTop',
  'paddingRight',
  'paddingBottom',
  'gridRowGap',
  'gridColumnGap'
] as const satisfies readonly (keyof SceneNode)[]

const PLACEMENT = ['x', 'y', 'width', 'height'] as const satisfies readonly (keyof SceneNode)[]

const STILL: MotionTransform = { x: 0, y: 0, rotation: 0, scaleX: 1, scaleY: 1 }

const laysOut = (layer: AnimatedLayer) => LAYOUT_FIELDS.some((field) => field in layer.fields)

/**
 * The outermost layer a change inside `id` can lay out again: `id`, or the auto layout holding it,
 * and on up while each is held in one, so the copy keeps every sibling that shares its space.
 */
function layoutContext(graph: SceneGraph, id: string): string {
  let current = graph.getNode(id)
  for (
    let parent = graph.getNode(current?.parentId ?? '');
    parent && parent.layoutMode !== 'NONE';
  ) {
    current = parent
    parent = graph.getNode(parent.parentId ?? '')
  }
  return current?.id ?? id
}

/**
 * The animated layers under `rootId` with the places and sizes layout gives every layer once
 * the animated sizes, padding and gaps are applied, as Figma lays an auto layout out again as
 * its keyframes play (live 2026-12-01: animated padding and spacing move the children). Layout
 * runs once on a copy of the root and the auto layouts around it, so the document is left as it is.
 */
export function withMotionLayout(
  graph: SceneGraph,
  rootId: string,
  layers: ReadonlyMap<string, AnimatedLayer>
): Map<string, AnimatedLayer> {
  const result = new Map(layers)
  const moving = [...layers].filter(([, layer]) => laysOut(layer))
  if (moving.length === 0) return result
  const { graph: copy } = extractExportGraph(graph, {
    scope: 'selection',
    nodeIds: [layoutContext(graph, rootId)]
  })
  for (const [id, layer] of moving) copy.updateNode(id, pick(layer.fields, LAYOUT_FIELDS))
  layOutScopesOnce(
    copy,
    moving.map(([id]) => id)
  )
  const visit = (id: string) => {
    const before = graph.getNode(id)
    const after = copy.getNode(id)
    if (!before || !after) return
    // Measured against what layout was given: a sampled size layout restores is a change too.
    const given = { ...before, ...pick(layers.get(id)?.fields ?? {}, ['width', 'height']) }
    const moved = PLACEMENT.filter((field) => after[field] !== given[field])
    if (moved.length > 0) {
      const layer = result.get(id)
      result.set(id, {
        fields: { ...layer?.fields, ...pick(after, moved) },
        transform: layer?.transform ?? STILL
      })
    }
    for (const child of before.childIds) visit(child)
  }
  visit(rootId)
  return result
}
