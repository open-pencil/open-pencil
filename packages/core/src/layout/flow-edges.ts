import type { SceneNode } from '@open-pencil/scene-graph'
import type { Vector } from '@open-pencil/scene-graph/primitives'
import type { AlignContent, Edges, LayoutNode } from '@open-pencil/taffy'

import { counterAxisGap, primaryAxisGap, siblingOverlap } from './item-spacing'
import { createLayoutNode, layoutPadding, mapAlign, mapJustify } from './node'

type Side = 'top' | 'right' | 'bottom' | 'left'

// The side a frame's flow ends on, which takes back the overlap of a negative gap.
function trailingSide(frame: SceneNode, direction: 'LTR' | 'RTL'): Side {
  if (frame.layoutMode !== 'HORIZONTAL') return 'bottom'
  return direction === 'RTL' ? 'left' : 'right'
}

/**
 * Where a wrapping frame puts its lines across: spread apart for space between, else together
 * where it aligns its children, as Figma packs them, one line or several (CSS's `align-content`).
 */
function wrappedLinesAlign(frame: SceneNode): AlignContent {
  if (frame.counterAxisAlignContent === 'SPACE_BETWEEN') return 'space-between'
  if (frame.counterAxisAlign === 'CENTER') return 'center'
  return frame.counterAxisAlign === 'MAX' ? 'flex-end' : 'flex-start'
}

/** How an auto layout frame lines up its children: axis, wrapping, alignment, and gaps. */
export function setFlexFlow(layoutNode: LayoutNode, frame: SceneNode): void {
  const horizontal = frame.layoutMode === 'HORIZONTAL'
  layoutNode.style.flexDirection = horizontal ? 'row' : 'column'
  layoutNode.style.flexWrap = frame.layoutWrap === 'WRAP' ? 'wrap' : 'nowrap'
  layoutNode.style.justifyContent = mapJustify(frame.primaryAxisAlign)
  layoutNode.style.alignItems = mapAlign(frame.counterAxisAlign)
  if (frame.layoutWrap === 'WRAP') layoutNode.style.alignContent = wrappedLinesAlign(frame)
  const primaryGap = primaryAxisGap(frame)
  const counterGap = counterAxisGap(frame)
  layoutNode.style.columnGap = horizontal ? primaryGap : counterGap
  layoutNode.style.rowGap = horizontal ? counterGap : primaryGap
}

/**
 * Which padding a flow box, the inner node a frame's children are laid out in, takes as margins.
 * CSS clamps negative padding, while Figma lets it grow the box children align, stretch, grow, and
 * wrap within past the frame's edges, so the box takes the `negative` sides. CSS also never sizes a
 * frame below its padding, while older Figma auto layout does, so there the box takes `all` sides.
 */
type FlowBoxPadding = 'negative' | 'all'

const flowBoxes = new WeakMap<LayoutNode, FlowBoxPadding>()

function hasNegativePadding(frame: SceneNode): boolean {
  return Object.values(layoutPadding(frame)).some((length) => length < 0)
}

// Figma saves sizes as 32-bit floats, so one saved at its padding can read slightly below it.
const SAVED_SIZE_NOISE = 0.01

/**
 * Whether layout may size a frame below its padding, as older Figma auto layout allows
 * (`shrinksPastPadding`): on an axis fixed below it, or one the frame fills, whose size is not
 * known until its parent is laid out. A hugging axis always holds its padding.
 */
export function mayShrinkPastPadding(
  frameNode: LayoutNode,
  frame: SceneNode,
  fills: (axis: 'width' | 'height') => boolean
): boolean {
  if (!frame.shrinksPastPadding || frame.layoutMode === 'GRID') {
    return false
  }
  const padding = layoutPadding(frame)
  const along = { width: padding.left + padding.right, height: padding.top + padding.bottom }
  return (['width', 'height'] as const).some((axis) => {
    if (along[axis] <= 0) {
      return false
    }
    const size = frameNode.style[axis]
    return typeof size === 'number' ? size < along[axis] - SAVED_SIZE_NOISE : fills(axis)
  })
}

/** The layout node a frame's children go into: the frame's own, or its flow box. */
export function insertFlowBox(
  frameNode: LayoutNode,
  frame: SceneNode,
  takesPadding: boolean
): LayoutNode {
  if (frame.layoutMode === 'GRID' || (!takesPadding && !hasNegativePadding(frame))) {
    return frameNode
  }
  const box = createLayoutNode()
  flowBoxes.set(box, takesPadding ? 'all' : 'negative')
  // Direction is not inherited from the frame's node, as each node takes its own.
  box.style.direction = frameNode.style.direction
  setFlexFlow(box, frame)
  box.style.flexGrow = 1
  box.style.flexShrink = 1
  frameNode.style.flexWrap = 'nowrap'
  frameNode.style.justifyContent = 'flex-start'
  frameNode.style.alignItems = 'stretch'
  frameNode.style.alignContent = 'flex-start'
  frameNode.style.columnGap = 0
  frameNode.style.rowGap = 0
  frameNode.append(box)
  return box
}

/** The laid-out node holding a frame's children, and where it sits in the frame. */
export function laidOutFlowBox(frameNode: LayoutNode): { node: LayoutNode; origin: Vector } {
  const box = frameNode.children.at(0)
  if (!box || !flowBoxes.has(box)) {
    return { node: frameNode, origin: { x: 0, y: 0 } }
  }
  return { node: box, origin: { x: box.layout.left, y: box.layout.top } }
}

const ALIGNED_SHARE: Partial<Record<string, number>> = { CENTER: 0.5, MAX: 1 }

/**
 * Where a child's flow starts in the frame. On an axis the frame is smaller than its padding, the
 * room left is negative and the flow box has no size there, so the child's alignment places it in
 * that room: from the padding at the start, centred in it, or back from the end. Elsewhere it is
 * the flow box's own origin.
 */
export function flowOriginOf(
  frameNode: LayoutNode,
  frame: SceneNode,
  flowBox: { node: LayoutNode; origin: Vector },
  child: SceneNode
): Vector {
  if (flowBoxes.get(flowBox.node) !== 'all') {
    return flowBox.origin
  }
  const padding = layoutPadding(frame)
  const roomX = frameNode.layout.width - padding.left - padding.right
  const roomY = frameNode.layout.height - padding.top - padding.bottom
  const lacksX = roomX < -SAVED_SIZE_NOISE
  const lacksY = roomY < -SAVED_SIZE_NOISE
  if (!lacksX && !lacksY) {
    return flowBox.origin
  }
  const row = frame.layoutMode === 'HORIZONTAL'
  const justified = ALIGNED_SHARE[frame.primaryAxisAlign] ?? 0
  const selfAlign =
    child.layoutAlignSelf === 'AUTO' ? frame.counterAxisAlign : child.layoutAlignSelf
  const aligned = ALIGNED_SHARE[selfAlign] ?? 0
  const shareX = row ? justified : aligned
  const fromLeft = frameNode.style.direction === 'rtl' ? 1 - shareX : shareX
  return {
    x: lacksX ? padding.left + fromLeft * roomX : flowBox.origin.x,
    y: lacksY ? padding.top + (row ? aligned : justified) * roomY : flowBox.origin.y
  }
}

/**
 * Lays out what CSS clamps: each in-flow child gives up a negative gap's overlap after it, and the
 * frame takes it back on its trailing side, so a hugging frame ends at its last child; a negative
 * side, or every side where the frame may shrink past its padding, becomes a margin of the flow
 * box. Margins go on physical edges, as a child reads logical ones in its own direction.
 */
export function setFlowEdges(
  frameNode: LayoutNode,
  box: LayoutNode,
  frame: SceneNode,
  flow: readonly LayoutNode[],
  direction: 'LTR' | 'RTL'
): void {
  const overlap = flow.length > 1 ? siblingOverlap(frame) : 0
  const padding = layoutPadding(frame)
  if (overlap === 0 && box === frameNode) return
  const trailing = trailingSide(frame, direction)
  padding[trailing] += overlap
  const sides: Side[] = ['top', 'right', 'bottom', 'left']
  const outer: Edges = {}
  const inner: Edges = {}
  const takesPadding = flowBoxes.get(box) === 'all'
  for (const side of sides) {
    outer[side] = takesPadding ? 0 : Math.max(0, padding[side])
    inner[side] = takesPadding ? padding[side] : Math.min(0, padding[side])
  }
  frameNode.style.padding = outer
  if (box !== frameNode) box.style.margin = inner
  if (overlap === 0) return
  for (const child of flow) child.style.margin = { ...child.style.margin, [trailing]: -overlap }
}
