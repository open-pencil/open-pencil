import type { LayoutSizing, SceneNode } from '@open-pencil/scene-graph'
import { layoutSizingInParent } from '@open-pencil/scene-graph/layout'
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

type Axis = 'width' | 'height'

/** How a frame is sized on each axis, its parent's Fill included. */
type AxisSizing = Readonly<Record<Axis, LayoutSizing>>

/** The axes on which a frame's padding does not hold or add to its size. */
type AxesFreeOfPadding = Readonly<Record<Axis, boolean>>

const NO_AXES: AxesFreeOfPadding = { width: false, height: false }

/**
 * The flow boxes, inner nodes a frame's children are laid out in, with the axes whose padding they
 * take as margins. CSS clamps negative padding, while Figma lets it grow the box children align,
 * stretch, grow, and wrap within past the frame's edges, so a flow box takes negative sides on any
 * axis. CSS also adds padding to a frame's share and never sizes a frame below it, while older
 * Figma auto layout does neither, so the box takes every side of an axis free of padding.
 */
const flowBoxes = new WeakMap<LayoutNode, AxesFreeOfPadding>()

function hasNegativePadding(frame: SceneNode): boolean {
  return Object.values(layoutPadding(frame)).some((length) => length < 0)
}

function paddingAlong(frame: SceneNode): Record<Axis, number> {
  const padding = layoutPadding(frame)
  return { width: padding.left + padding.right, height: padding.top + padding.bottom }
}

// Figma saves sizes as 32-bit floats, so one saved at its padding can read slightly below it.
const SAVED_SIZE_NOISE = 0.01

/** The size a node asks for on an axis, within its own minimum and maximum; none unless in pixels. */
function limitedSize({ style }: LayoutNode, axis: Axis): number | undefined {
  const size = style[axis]
  if (typeof size !== 'number') {
    return undefined
  }
  const min = axis === 'width' ? style.minWidth : style.minHeight
  const max = axis === 'width' ? style.maxWidth : style.maxHeight
  const capped = typeof max === 'number' ? Math.min(size, max) : size
  return typeof min === 'number' ? Math.max(capped, min) : capped
}

/**
 * Whether a frame that hugs or fills an axis has a maximum there smaller than its padding, which
 * it takes whatever its version. A fixed size follows the version instead.
 */
function cappedBelowPadding(
  { style }: LayoutNode,
  frame: SceneNode,
  axis: Axis,
  sizing: AxisSizing
): boolean {
  const [min, max] =
    axis === 'width' ? [style.minWidth, style.maxWidth] : [style.minHeight, style.maxHeight]
  if (sizing[axis] === 'FIXED' || typeof max !== 'number') {
    return false
  }
  const most = typeof min === 'number' ? Math.max(min, max) : max
  return most < paddingAlong(frame)[axis] - SAVED_SIZE_NOISE
}

/**
 * The axes on which older Figma auto layout (`shrinksPastPadding`) sizes a frame apart from its
 * padding. A size of the frame's own follows the frame's version. One it fills follows its
 * parent's: an older parent shares its room equally whatever the padding, and lets the frame be
 * smaller than its padding when the frame is older too. A hugging axis holds its padding, and no
 * version holds it past the maximum of an axis that hugs or fills.
 */
function axesFreeOfPadding(
  frameNode: LayoutNode,
  frame: SceneNode,
  sizing: AxisSizing,
  parent?: SceneNode
): AxesFreeOfPadding {
  if (frame.layoutMode === 'GRID') {
    return NO_AXES
  }
  const along = paddingAlong(frame)
  const isFree = (axis: Axis): boolean => {
    if (along[axis] <= 0) {
      return false
    }
    if (cappedBelowPadding(frameNode, frame, axis, sizing)) {
      return true
    }
    const size = limitedSize(frameNode, axis)
    if (size !== undefined) {
      return frame.shrinksPastPadding && size < along[axis] - SAVED_SIZE_NOISE
    }
    if (!parent) {
      return false
    }
    const relative = axis === 'width' ? frame.relativeWidth : frame.relativeHeight
    if (relative?.basis === 'PARENT') {
      return frame.shrinksPastPadding
    }
    const direction = axis === 'width' ? 'HORIZONTAL' : 'VERTICAL'
    const inParent = layoutSizingInParent(parent, frame, direction)
    // A fixed side without a size of its own follows the other by a locked ratio.
    if (inParent === 'FIXED') {
      return frame.shrinksPastPadding
    }
    return (
      parent.shrinksPastPadding &&
      inParent === 'FILL' &&
      (frame.shrinksPastPadding || parent.layoutMode === direction)
    )
  }
  return { width: isFree('width'), height: isFree('height') }
}

/**
 * Keeps a frame at its padding where CSS's own floor does not do it: on an axis free of padding,
 * for a frame of the current version, and on the side a locked ratio follows, as CSS takes the
 * ratio from that side's size before its padding holds it.
 */
function holdPadding(
  frameNode: LayoutNode,
  frame: SceneNode,
  free: AxesFreeOfPadding,
  sizing: AxisSizing
): void {
  const { style } = frameNode
  const along = paddingAlong(frame)
  for (const [axis, key, across] of [
    ['width', 'minWidth', 'height'],
    ['height', 'minHeight', 'width']
  ] as const) {
    const leadsRatio = style.aspectRatio !== undefined && style[across] === 'auto'
    const holds = free[axis]
      ? !frame.shrinksPastPadding && !cappedBelowPadding(frameNode, frame, axis, sizing)
      : leadsRatio
    if (!holds || along[axis] <= 0) {
      continue
    }
    const min = style[key]
    style[key] = typeof min === 'number' ? Math.max(min, along[axis]) : along[axis]
  }
}

/** The layout node a frame's children go into: the frame's own, or its flow box. */
export function insertFlowBox(
  frameNode: LayoutNode,
  frame: SceneNode,
  sizing: AxisSizing,
  parent?: SceneNode
): LayoutNode {
  if (frame.layoutMode === 'GRID') {
    return frameNode
  }
  const free = axesFreeOfPadding(frameNode, frame, sizing, parent)
  holdPadding(frameNode, frame, free, sizing)
  if (!free.width && !free.height && !hasNegativePadding(frame)) {
    return frameNode
  }
  const box = createLayoutNode()
  flowBoxes.set(box, free)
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
 * that room: from the padding at the start, centred in it, or back from the end. A frame of the
 * current version counts that room as none. Elsewhere it is the flow box's own origin.
 */
export function flowOriginOf(
  frameNode: LayoutNode,
  frame: SceneNode,
  flowBox: { node: LayoutNode; origin: Vector },
  child: SceneNode
): Vector {
  const free = flowBoxes.get(flowBox.node) ?? NO_AXES
  const padding = layoutPadding(frame)
  const roomX = frameNode.layout.width - padding.left - padding.right
  const roomY = frameNode.layout.height - padding.top - padding.bottom
  const lacksX = free.width && roomX < -SAVED_SIZE_NOISE
  const lacksY = free.height && roomY < -SAVED_SIZE_NOISE
  if (!lacksX && !lacksY) {
    return flowBox.origin
  }
  const lacking = frame.shrinksPastPadding ? 1 : 0
  const row = frame.layoutMode === 'HORIZONTAL'
  const justified = ALIGNED_SHARE[frame.primaryAxisAlign] ?? 0
  const selfAlign =
    child.layoutAlignSelf === 'AUTO' ? frame.counterAxisAlign : child.layoutAlignSelf
  const aligned = ALIGNED_SHARE[selfAlign] ?? 0
  const shareX = row ? justified : aligned
  const fromLeft = frameNode.style.direction === 'rtl' ? 1 - shareX : shareX
  return {
    x: lacksX ? padding.left + lacking * fromLeft * roomX : flowBox.origin.x,
    y: lacksY ? padding.top + lacking * (row ? aligned : justified) * roomY : flowBox.origin.y
  }
}

/**
 * Lays out what CSS clamps: each in-flow child gives up a negative gap's overlap after it, and the
 * frame takes it back on its trailing side, so a hugging frame ends at its last child; a negative
 * side, or every side of an axis free of padding, becomes a margin of the flow box. Margins go on physical edges, as a child reads logical ones in its own direction.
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
  const free = flowBoxes.get(box) ?? NO_AXES
  for (const side of sides) {
    const takesPadding = side === 'top' || side === 'bottom' ? free.height : free.width
    outer[side] = takesPadding ? 0 : Math.max(0, padding[side])
    inner[side] = takesPadding ? padding[side] : Math.min(0, padding[side])
  }
  frameNode.style.padding = outer
  if (box !== frameNode) box.style.margin = inner
  if (overlap === 0) return
  for (const child of flow) child.style.margin = { ...child.style.margin, [trailing]: -overlap }
}
