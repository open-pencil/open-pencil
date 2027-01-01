import type { ConstraintType, RelativeSize, SceneGraph, SceneNode } from '@open-pencil/scene-graph'
import { enforcedAspectRatio, layoutSizingInParent } from '@open-pencil/scene-graph/layout'

import type { DesignStyleDeclaration } from '../types'
import { borderWidthField, borderWidths, strokeIsShadows } from './css'
import type { FieldCSS } from './paint-style'
import { turnShift } from './turn'

const AXES = {
  width: { constraint: 'horizontalConstraint', start: 'left', end: 'right', at: 'x' },
  height: { constraint: 'verticalConstraint', start: 'top', end: 'bottom', at: 'y' }
} as const

type Axis = keyof typeof AXES

const POSITIONED = new Set(['relative', 'absolute', 'fixed', 'sticky'])

export function isPositioned(position: unknown): boolean {
  return typeof position === 'string' && POSITIONED.has(position)
}

export function becomeContainingBlock(style: DesignStyleDeclaration): void {
  if (!isPositioned(style.position)) {
    style.position = 'relative'
  }
}

const length = (value: number) => `${Number(value.toFixed(3))}px`
export const percent = (value: number) => `${Number((value * 100).toFixed(4))}%`

function relativeAlong(node: SceneNode, axis: 'width' | 'height'): boolean {
  return (axis === 'width' ? node.relativeWidth : node.relativeHeight) !== null
}

/**
 * The share CSS sizes a layer by along `axis`. Preview draws inside the editor's window, not
 * the design's viewport, so it gives a share of the viewport in pixels instead.
 */
export function sharedAlong(
  node: SceneNode,
  axis: 'width' | 'height',
  preview: boolean
): RelativeSize | null {
  const relative = axis === 'width' ? node.relativeWidth : node.relativeHeight
  return relative && !(preview && relative.basis === 'VIEWPORT') ? relative : null
}

/**
 * The border a placed layer's `%` measures inside along `axis`, which its share is not: its
 * width, and as CSS writes it when a side is bound to a token, so the share follows a mode.
 */
function borderAlong(
  node: SceneNode,
  parent: SceneNode | undefined,
  axis: Axis,
  preview: boolean,
  css: FieldCSS
): { width: number; bound: string | null } {
  const frame = placement(node, parent)?.parent
  if (!frame || strokeIsShadows(frame, preview)) return { width: 0, bound: null }
  const widths = borderWidths(frame)
  const sides = [AXES[axis].start, AXES[axis].end].filter((side) => widths[side] > 0)
  const written = sides.map((side) =>
    css(borderWidthField(frame, side), length(widths[side]), frame)
  )
  const bound = written.some((width, i) => width !== length(widths[sides[i]]))
  return {
    width: sides.reduce((sum, side) => sum + widths[side], 0),
    bound: bound ? written.join(' + ') : null
  }
}

/**
 * `scale` of a share as CSS writes it: `vw` and `vh` of the viewport, or `%` of the parent. A
 * placed layer's `%` measures inside its parent's border, but a stroke on the canvas leaves the
 * box whole, so the share takes its part of the border back.
 */
export function shareCSS(
  node: SceneNode,
  parent: SceneNode | undefined,
  size: RelativeSize,
  axis: Axis,
  preview: boolean,
  css: FieldCSS,
  scale = 1
): string {
  const share = Number((size.percent * scale).toFixed(4))
  if (size.basis === 'VIEWPORT') return `${share}${axis === 'width' ? 'vw' : 'vh'}`
  const border = borderAlong(node, parent, axis, preview, css)
  if (border.bound)
    return `calc(${share}% + (${border.bound}) * ${Number((share / 100).toFixed(6))})`
  return shifted(`${share}%`, (border.width * share) / 100)
}

/**
 * The side a locked ratio sizes: a layer's one relative side drives it, as layout keeps it
 * (`layout/node.ts` in Core), and the fixed side follows. A layer relative on both sides keeps
 * them apart, and one hugging or filling its other side keeps that sizing.
 */
export function ratioFollower(node: SceneNode, parent: SceneNode | undefined): Axis | null {
  if (Boolean(node.relativeWidth) === Boolean(node.relativeHeight)) return null
  if (!parent || enforcedAspectRatio(node) === null) return null
  const along = node.relativeWidth ? 'VERTICAL' : 'HORIZONTAL'
  if (layoutSizingInParent(parent, node, along) !== 'FIXED') return null
  return node.relativeWidth ? 'height' : 'width'
}

const LIMITS = {
  width: ['minWidth', 'maxWidth'],
  height: ['minHeight', 'maxHeight']
} as const

/**
 * Where a share centred `offset` off its parent's centre starts: half of it back from the
 * centre, as `%` of the parent or `vw` and `vh` of the viewport, within the minimum and maximum
 * sizes CSS applies to the width it uses.
 */
function centredShare(
  node: SceneNode,
  parent: SceneNode | undefined,
  size: RelativeSize,
  axis: 'width' | 'height',
  offset: number,
  preview: boolean,
  css: FieldCSS
): string {
  const half = Number((size.percent / 2).toFixed(4))
  const [minField, maxField] = axis === 'width' ? LIMITS.width : LIMITS.height
  const min = node[minField]
  const max = node[maxField]
  const border = borderAlong(node, parent, axis, preview, css)
  if (size.basis === 'PARENT' && min === null && max === null && !border.bound)
    return shifted(`${Number((50 - half).toFixed(4))}%`, offset - (border.width * half) / 100)
  // Half a limit as size export writes it, so a limit bound to a token stays bound.
  const halfOf = (field: string, value: number) => {
    const written = css(field, length(value))
    return written === length(value) ? length(value / 2) : `${written} / 2`
  }
  let used = shareCSS(node, parent, size, axis, preview, css, 0.5)
  if (max !== null) used = `min(${used}, ${halfOf(maxField, max)})`
  if (min !== null) used = `max(${used}, ${halfOf(minField, min)})`
  const moved =
    Number(offset.toFixed(3)) === 0 ? '' : ` ${offset < 0 ? '-' : '+'} ${length(Math.abs(offset))}`
  return `calc(50% - ${used}${moved})`
}

/** A percentage of the containing block moved by a length, as `calc()` when it moves. */
function shifted(base: string, by: number): string {
  if (Number(by.toFixed(3)) === 0) return base
  return `calc(${base} ${by < 0 ? '-' : '+'} ${length(Math.abs(by))})`
}

/**
 * A placed layer along one axis, measured in the box CSS places it in: inside the parent's
 * border, which a stroke on the canvas does not take from its children. Preview draws a solid
 * stroke as shadows, which leave the box whole. A parent with no size on the axis leaves its box
 * to the page, so its children keep their start and size there.
 */
function placedAxis(node: SceneNode, parent: SceneNode | undefined, axis: Axis, preview: boolean) {
  const { constraint, start, end, at } = AXES[axis]
  const bordered = parent && !strokeIsShadows(parent, preview)
  const border = bordered ? borderWidths(parent) : undefined
  const inset = border?.[start] ?? 0
  const room = (parent?.[axis] ?? 0) - inset - (border?.[end] ?? 0)
  const kind: ConstraintType = parent && room > 0 ? node[constraint] : 'MIN'
  const before = node[at] + turnShift(node)[at] - inset
  return { kind, room, before, after: room - before - node[axis] }
}

/**
 * Whether a placed layer's constraint sizes it along an axis: Left and Right and Scale both size
 * it from the parent, so it takes no fixed size.
 */
export function constraintSizes(
  node: SceneNode,
  parent: SceneNode | undefined,
  axis: Axis,
  preview: boolean
): boolean {
  const { kind } = placedAxis(node, parent, axis, preview)
  return kind === 'STRETCH' || kind === 'SCALE'
}

/**
 * Whether a layer's parent leaves it to its coordinates: it is absolutely positioned, or its
 * parent frame has no auto layout. The parent it is placed in is the one its constraints follow.
 */
export function placement(
  node: SceneNode,
  parent: SceneNode | undefined
): { parent: SceneNode | undefined } | null {
  const frame = parent?.type === 'CANVAS' ? undefined : parent
  if (node.layoutPositioning === 'ABSOLUTE' || frame?.layoutMode === 'NONE')
    return { parent: frame }
  return null
}

/**
 * Whether a frame places any of its children itself: every one without auto layout, else those
 * taken out of it.
 */
function placesChildren(graph: SceneGraph, node: SceneNode): boolean {
  if (node.type === 'TEXT') return false
  if (node.layoutMode === 'NONE') return node.childIds.length > 0
  return graph.getChildren(node.id).some((child) => child.layoutPositioning === 'ABSOLUTE')
}

/**
 * Place a layer by its constraints when its parent does not lay it out. A frame that places its
 * children, as one without auto layout does or one with a child out of it, becomes their
 * containing block.
 */
export function addPositioning(
  style: DesignStyleDeclaration,
  graph: SceneGraph,
  node: SceneNode,
  parent: SceneNode | undefined,
  preview: boolean,
  css: FieldCSS
): void {
  const placed = placement(node, parent)
  if (placed) {
    style.position = 'absolute'
    addConstrainedPlacement(style, node, placed.parent, preview, css)
  } else if (placesChildren(graph, node)) {
    style.position = 'relative'
  }
}

/**
 * Place a layer by its constraints, so it follows the parent when the page resizes it as the
 * canvas does (`resize.ts` in `@open-pencil/scene-graph`): Left and Top keep the start edge,
 * Right and Bottom the end edge, Center the offset from the centre, Left and Right both edges,
 * and Scale its share of the parent. A stretched size is written out rather than left to both
 * edges, which an image would not fill.
 */
function addConstrainedPlacement(
  style: DesignStyleDeclaration,
  node: SceneNode,
  parent: SceneNode | undefined,
  preview: boolean,
  css: FieldCSS
): void {
  for (const axis of ['width', 'height'] as const) {
    const { start, end } = AXES[axis]
    const { kind, room, before, after } = placedAxis(node, parent, axis, preview)
    if (kind === 'MAX') {
      style[end] = length(after)
    } else if (kind === 'CENTER' && axis === ratioFollower(node, parent)) {
      // The ratio sizes this side as its share changes, so the box is moved back by half itself.
      style[start] = shifted('50%', before + node[axis] / 2 - room / 2)
      style.translate = axis === 'width' ? '-50% 0' : '0 -50%'
    } else if (kind === 'CENTER') {
      const relative = sharedAlong(node, axis, preview)
      // A share resizes with its basis, so its centre, not its start, keeps the offset.
      style[start] = relative
        ? centredShare(
            node,
            parent,
            relative,
            axis,
            before + node[axis] / 2 - room / 2,
            preview,
            css
          )
        : shifted('50%', before - room / 2)
    } else if (kind === 'STRETCH') {
      style[start] = length(before)
      // A relative size is written as its share (`projection.ts`), which this would replace.
      if (!relativeAlong(node, axis)) style[axis] = shifted('100%', node[axis] - room)
    } else if (kind === 'SCALE') {
      style[start] = percent(before / room)
      if (!relativeAlong(node, axis)) style[axis] = percent(node[axis] / room)
    } else {
      style[start] = length(before)
    }
  }
}

/** What a box draws itself, which a layer drawn as an image or an SVG draws instead. */
const BOX_PAINT = /^(background|border|box-shadow|outline|filter|padding)/

/**
 * `style` without what the box draws or insets its content by: where the box is, its size,
 * opacity, and transform.
 */
export function boxPlacement(style: DesignStyleDeclaration): DesignStyleDeclaration {
  return Object.fromEntries(Object.entries(style).filter(([property]) => !BOX_PAINT.test(property)))
}

/**
 * The axis a layer stretches across its flow up to a maximum size on, which then aligns as its
 * parent aligns the rest, as on the canvas. CSS puts a stretched item that reaches its maximum
 * at the start, so it fills the full size instead, which keeps the parent's alignment.
 */
export function cappedStretch(
  node: SceneNode,
  parent: SceneNode | undefined
): 'width' | 'height' | null {
  if (node.layoutAlignSelf !== 'STRETCH' || node.layoutPositioning === 'ABSOLUTE') return null
  if (parent?.layoutMode === 'VERTICAL' && node.maxWidth !== null) return 'width'
  // A percentage height resolves only against a row's own height, not one its content sets.
  const tall = parent?.layoutMode === 'HORIZONTAL' && parent.counterAxisSizing === 'FIXED'
  if (tall && node.maxHeight !== null) return 'height'
  return null
}
