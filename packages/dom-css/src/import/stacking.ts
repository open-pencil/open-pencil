import { pick } from 'es-toolkit'

import type { SceneGraph, SceneNode } from '@open-pencil/scene-graph'
import { parseCSSNumber } from '@open-pencil/scene-graph/css'
import { includedStrokeWeights } from '@open-pencil/scene-graph/layout'

import type { DesignStyleDeclaration } from '../types'
import { pickStyle } from './css-values'
import type { FlowBlock } from './flow'

/** A child the parent paints out of tree order, by its `z-index`. */
interface StackedChild {
  id: string
  z: number
  /** Its place in the parent's children as the page has them. */
  index: number
}

/**
 * A container whose positioned children paint in `z-index` order, recorded when its children are
 * made and applied once layout has sized them, by `applyStacking`.
 */
export interface Stacking {
  parentId: string
  /** Whether the parent is a stacking context, which keeps negative layers above its background. */
  isContext: boolean
  children: StackedChild[]
  /**
   * Positioned children that stay in the parent's auto layout, which cannot move without moving
   * the boxes around them: those that paint over a moved child keep it under them.
   */
  inFlow: StackedChild[]
}

/** Stacking orders by the container each is for. */
export type Stackings = Stacking[]

function isPositioned(style: DesignStyleDeclaration): boolean {
  const position = pickStyle(style, 'position')?.trim()
  return position !== undefined && position !== 'static'
}

/** A positioned box's `z-index`, or null for `auto` and for a box that is not positioned. */
function zIndexOf(style: DesignStyleDeclaration): number | null {
  if (!isPositioned(style)) return null
  const z = parseCSSNumber(pickStyle(style, 'z-index'))
  return z !== null && Number.isInteger(z) ? z : null
}

/** Whether a box starts a stacking context of its own, as CSS decides it for the common cases. */
function formsStackingContext(style: DesignStyleDeclaration): boolean {
  const value = (property: string) => pickStyle(style, property)?.trim()
  const position = value('position')
  const opacity = parseCSSNumber(value('opacity'))
  return (
    zIndexOf(style) !== null ||
    position === 'fixed' ||
    position === 'sticky' ||
    (opacity !== null && opacity < 1) ||
    (value('transform') ?? 'none') !== 'none' ||
    (value('filter') ?? 'none') !== 'none' ||
    value('isolation') === 'isolate' ||
    (value('mix-blend-mode') ?? 'normal') !== 'normal' ||
    (value('mask-image') ?? 'none') !== 'none'
  )
}

/** Whether `upper` paints over `lower`: a higher `z-index`, or the same one later in the page. */
function paintsOver(upper: StackedChild, lower: StackedChild): boolean {
  return upper.z > lower.z || (upper.z === lower.z && upper.index > lower.index)
}

/**
 * The paint order a container's children have where CSS paints them out of tree order, or null
 * when none is: positioned boxes paint after the boxes in the flow, a positive `z-index` later
 * still and a negative one first. Only children out of the flow move, absolutely positioned ones
 * or any in a container without auto layout, so the order of the flow is kept; a positioned box
 * that stays in the flow still paints over one that moves before it in the page.
 */
export function stackingOf(
  node: SceneNode,
  style: DesignStyleDeclaration,
  parts: readonly FlowBlock[]
): Stacking | null {
  const children: StackedChild[] = []
  const inFlow: StackedChild[] = []
  let flowAfter = false
  for (const [index, { layer, style: childStyle }] of parts.entries()) {
    const movable = layer.layoutPositioning === 'ABSOLUTE' || node.layoutMode === 'NONE'
    const z = zIndexOf(childStyle) ?? 0
    if (!isPositioned(childStyle) || !movable) {
      // A positioned box before a box in the flow is painted out of tree order.
      if (children.some((child) => child.z === 0)) flowAfter = true
      if (isPositioned(childStyle)) inFlow.push({ id: layer.id, z, index })
      continue
    }
    children.push({ id: layer.id, z, index })
  }
  // A positioned box in the flow with a positive `z-index` paints over every moved one at 0.
  const stacked = inFlow.some((box) => box.z > 0)
  if (!flowAfter && !stacked && children.every((child) => child.z === 0)) return null
  return { parentId: node.id, isContext: formsStackingContext(style), children, inFlow }
}

/**
 * Puts each container's children in the order CSS paints them: negative layers first, lowest
 * first, then the boxes in the flow as they were, then positioned ones, lowest first and in tree
 * order at the same level. A container that is not a
 * stacking context paints its negative layers under its own background, which a layer's fills
 * cannot go under, so its fills move to a layer of their own above those children.
 */
export function applyStacking(graph: SceneGraph, stackings: Stackings): void {
  for (const { parentId, isContext, children, inFlow } of stackings) {
    const parent = graph.getNode(parentId)
    if (!parent) continue
    const below = children.filter((child) => child.z < 0).toSorted((a, b) => a.z - b.z)
    // Sorted stably, so positioned boxes at the same level keep their tree order.
    const above = children.filter((child) => child.z >= 0).toSorted((a, b) => a.z - b.z)
    const moved = new Set(children.map((child) => child.id))
    const order = [
      ...below.map((child) => child.id),
      ...parent.childIds.filter((id) => !moved.has(id))
    ]
    for (const child of above) {
      // Under the first positioned box in the flow that paints over it, else over every box.
      const over = inFlow.find((box) => paintsOver(box, child))
      const at = over ? order.indexOf(over.id) : -1
      if (at < 0) order.push(child.id)
      else order.splice(at, 0, child.id)
    }
    for (const [index, id] of order.entries()) graph.insertChildAt(id, parentId, index)
    if (below.length > 0 && !isContext) liftBackground(graph, parent, below.length)
  }
}

/** A layer's border: its strokes and the weight of each side. */
const BORDER_FIELDS = [
  'strokes',
  'dashPattern',
  'borderTopWeight',
  'borderRightWeight',
  'borderBottomWeight',
  'borderLeftWeight',
  'independentStrokeWeights'
] as const satisfies readonly (keyof SceneNode)[]

/**
 * Moves a container's fills into a layer of its own at `index`, its size and corners, and with
 * `withBorder` its border too, as a mask that clips the box's own paint needs.
 */
export function liftBackground(
  graph: SceneGraph,
  parent: SceneNode,
  index: number,
  withBorder = false
): void {
  const border = withBorder && parent.strokes.some((stroke) => stroke.visible)
  if (!border && !parent.fills.some((fill) => fill.visible)) return
  const background = graph.createNode('RECTANGLE', parent.id, {
    name: 'background',
    x: 0,
    y: 0,
    width: parent.width,
    height: parent.height,
    fills: parent.fills,
    cornerRadius: parent.cornerRadius,
    topLeftRadius: parent.topLeftRadius,
    topRightRadius: parent.topRightRadius,
    bottomRightRadius: parent.bottomRightRadius,
    bottomLeftRadius: parent.bottomLeftRadius,
    independentCorners: parent.independentCorners,
    ...(border && pick(parent, BORDER_FIELDS)),
    layoutPositioning: parent.layoutMode === 'NONE' ? 'AUTO' : 'ABSOLUTE'
  })
  graph.insertChildAt(background.id, parent.id, index)
  // A border auto layout counts inside the padding keeps its room there once its paint moves.
  const inset = includedStrokeWeights(parent)
  const room = border && {
    strokes: [],
    paddingTop: parent.paddingTop + inset.top,
    paddingRight: parent.paddingRight + inset.right,
    paddingBottom: parent.paddingBottom + inset.bottom,
    paddingLeft: parent.paddingLeft + inset.left
  }
  graph.updateNode(parent.id, { fills: [], ...room })
}
