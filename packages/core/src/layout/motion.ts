import { uniq } from 'es-toolkit/array'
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
 * Whether layout has anything to do when `id` changes size, padding, or gaps: when it sits in an
 * auto layout's flow, holds layers its size places, is text whose lines follow its width, or has
 * limits its size is kept within. A shape sized freely in a plain frame moves nothing else, as
 * most of an imported animation's do every frame.
 */
function reachesLayout(graph: SceneGraph, id: string): boolean {
  const node = graph.getNode(id)
  if (!node) return false
  const parent = graph.getNode(node.parentId ?? '')
  const inFlow =
    parent !== undefined && parent.layoutMode !== 'NONE' && node.layoutPositioning !== 'ABSOLUTE'
  const limited =
    node.minWidth !== null ||
    node.maxWidth !== null ||
    node.minHeight !== null ||
    node.maxHeight !== null
  return inFlow || node.childIds.length > 0 || node.type === 'TEXT' || limited
}

/** Whether `id` is `ancestor` or inside it. */
function within(graph: SceneGraph, id: string, ancestor: string): boolean {
  for (let node = graph.getNode(id); node; node = graph.getNode(node.parentId ?? ''))
    if (node.id === ancestor) return true
  return false
}

/**
 * The outermost layer a change inside `id` can lay out again: `id`, or the auto layout holding it,
 * and on up while each is held in one, so the copy keeps every sibling that shares its space.
 */
export function layoutContext(graph: SceneGraph, id: string): string {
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

/** `id` and the layers above it, up to and including `top`. */
function chainUpTo(graph: SceneGraph, id: string, top: string): string[] {
  const chain: string[] = []
  for (let node = graph.getNode(id); node; node = graph.getNode(node.parentId ?? '')) {
    chain.push(node.id)
    if (node.id === top) break
  }
  return chain
}

/**
 * The animated layers under `rootIds` with the places and sizes layout gives every layer once
 * the animated sizes, padding and gaps are applied, as Figma lays an auto layout out again as
 * its keyframes play (live 2026-12-01: animated padding and spacing move the children), an
 * imported instance's included. Layout runs once, on one copy of the roots and the auto layouts
 * around them, so roots that share a layout move each other and the document is left as it is.
 * The auto layouts around a root that layout moves are given too, for an export that draws the
 * root apart from them.
 */
export function withMotionLayout(
  graph: SceneGraph,
  rootIds: readonly string[],
  layers: ReadonlyMap<string, AnimatedLayer>
): Map<string, AnimatedLayer> {
  const result = new Map(layers)
  const moving = [...layers].filter(([id, layer]) => laysOut(layer) && reachesLayout(graph, id))
  if (moving.length === 0) return result
  // Only the layouts a change reaches are copied and laid out again; the rest stay as they are.
  const contexts = new Map(
    rootIds
      .map((id) => [id, layoutContext(graph, id)] as const)
      .filter(([, context]) => moving.some(([id]) => within(graph, id, context)))
  )
  if (contexts.size === 0) return result
  const { graph: copy } = extractExportGraph(graph, {
    scope: 'selection',
    nodeIds: uniq([...contexts.values()])
  })
  for (const [id, layer] of moving) copy.updateNode(id, pick(layer.fields, LAYOUT_FIELDS))
  // The motion pass lays out the instances it changes, which a load leaves as their file saved.
  const relaid = new Set(moving.flatMap(([id]) => chainUpTo(copy, id, '')))
  layOutScopesOnce(
    copy,
    moving.map(([id]) => id),
    relaid
  )
  const record = (id: string) => {
    const before = graph.getNode(id)
    const after = copy.getNode(id)
    if (!before || !after) return undefined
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
    return before
  }
  const visit = (id: string) => {
    for (const child of record(id)?.childIds ?? []) visit(child)
  }
  for (const [id, context] of contexts) {
    visit(id)
    for (const above of chainUpTo(graph, id, context).slice(1)) record(above)
  }
  return result
}
