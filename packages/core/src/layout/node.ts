import type { GridTrack, SceneGraph, SceneNode } from '@open-pencil/scene-graph'
import {
  clampLayoutLength,
  enforcedAspectRatio,
  heldHugAxes,
  includedStrokeWeights,
  layoutSizing,
  layoutSizingInParent,
  MAX_LAYOUT_LENGTH,
  relativeBasisSize,
  resolveRelativeSize
} from '@open-pencil/scene-graph/layout'
import {
  type AlignContent,
  type AlignItems,
  type GridTrack as LayoutTrack,
  LayoutNode
} from '@open-pencil/taffy'

import { ownAxisAlong, turnOf } from './turn/kind'

/**
 * A layout node with auto layout's defaults where they differ from CSS's, as Figma lays layers
 * out: children stack in a column and never shrink below their size, wrapped lines pack at the
 * start, and a box has no automatic minimum size.
 */
export function createLayoutNode(): LayoutNode {
  return new LayoutNode({
    flexDirection: 'column',
    flexShrink: 0,
    alignContent: 'flex-start',
    minWidth: 0,
    minHeight: 0
  })
}

/**
 * Measures a leaf, such as text, by the width layout gives it: the width layout fixed, else a
 * definite width it has room for, else none, when it is sized to its content.
 */
export function measureByWidth(
  layoutNode: LayoutNode,
  measure: (width: number | undefined) => { width: number; height: number }
): void {
  layoutNode.measure = (known, available) =>
    measure(known.width ?? (typeof available.width === 'number' ? available.width : undefined))
}

/** A layout container's padding, with the strokes it includes in layout added to each side. */
export function setLayoutPadding(layoutNode: LayoutNode, node: SceneNode): void {
  layoutNode.style.padding = layoutPadding(node)
}

/** A layout container's padding on each side, with the strokes it includes in layout added. */
export function layoutPadding(
  node: SceneNode
): Record<'top' | 'right' | 'bottom' | 'left', number> {
  const stroke = includedStrokeWeights(node)
  return {
    top: node.paddingTop + stroke.top,
    right: node.paddingRight + stroke.right,
    bottom: node.paddingBottom + stroke.bottom,
    left: node.paddingLeft + stroke.left
  }
}

export function configureAbsoluteChild(item: LayoutNode, child: SceneNode): void {
  item.style.position = 'absolute'
  item.style.inset = { left: child.x, top: child.y }
  item.style.width = child.width
  item.style.height = child.height
}

/**
 * Whether a layer's shares of its parent resolve to pixels against the parent as it is when the
 * layout tree is built, as a layer turned a quarter or at an angle lays out across its own axes;
 * a parent layout resizes after that lays the layer out again.
 */
export function sharesInPixels(child: SceneNode): boolean {
  const turn = turnOf(child)
  return (
    (turn === 'quarter' || turn === 'oblique') &&
    (child.relativeWidth?.basis === 'PARENT' || child.relativeHeight?.basis === 'PARENT')
  )
}

/** The own size each layer turned at an angle took as its layout node was built. */
const obliqueSizes = new WeakMap<LayoutNode, Pick<SceneNode, 'width' | 'height'>>()

/**
 * A layer turned at an angle with its relative sizes resolved on its own axes, so the box layout
 * stacks is the bounds of the size it takes; a locked ratio carries one share, within its limits,
 * to the other side. `item` keeps the size for placement (`obliqueSizeOf`), as the basis may
 * change before layout writes back. Any other layer is returned as it is.
 */
export function atObliqueShares(item: LayoutNode, graph: SceneGraph, child: SceneNode): SceneNode {
  if (turnOf(child) !== 'oblique' || (!child.relativeWidth && !child.relativeHeight)) return child
  const bounded = (value: number, min: number | null, max: number | null) =>
    clampLayoutLength(Math.max(min ?? 0, Math.min(max ?? MAX_LAYOUT_LENGTH, value)))
  const share = (axis: 'HORIZONTAL' | 'VERTICAL') => {
    const [relative, own, min, max] =
      axis === 'HORIZONTAL'
        ? [child.relativeWidth, child.width, child.minWidth, child.maxWidth]
        : [child.relativeHeight, child.height, child.minHeight, child.maxHeight]
    const basis = relative ? relativeBasisSize(graph, child, axis, relative.basis) : undefined
    return bounded(
      relative && basis !== undefined ? resolveRelativeSize(relative, basis) : own,
      min,
      max
    )
  }
  let width = share('HORIZONTAL')
  let height = share('VERTICAL')
  const ratio = enforcedAspectRatio(child)
  const parent = child.parentId ? graph.getNode(child.parentId) : undefined
  if (ratio !== null && parent && Boolean(child.relativeWidth) !== Boolean(child.relativeHeight)) {
    const follower = child.relativeWidth ? 'VERTICAL' : 'HORIZONTAL'
    if (layoutSizingInParent(parent, child, follower) === 'FIXED') {
      if (follower === 'VERTICAL') height = bounded(width / ratio, child.minHeight, child.maxHeight)
      else width = bounded(height * ratio, child.minWidth, child.maxWidth)
    }
  }
  obliqueSizes.set(item, { width, height })
  return { ...child, width, height }
}

/** A layer as its layout node was built: one turned at an angle at the size it took then. */
export function obliqueSizeOf(item: LayoutNode, child: SceneNode): SceneNode {
  const size = obliqueSizes.get(item)
  return size ? { ...child, ...size } : child
}

/**
 * Size a child with a relative size on each axis it has one: a share of its parent as CSS `%`,
 * which layout measures against the parent's box as it lays the parent out, or of the viewport in
 * pixels. A child turned a quarter lays out across its own axes, so its shares resolve to pixels
 * against the parent as it is, and its own width sizes the box layout stacks as tall; one turned
 * at an angle comes sized already (`atObliqueShares`).
 */
export function applyRelativeSize(item: LayoutNode, graph: SceneGraph, child: SceneNode): void {
  const turn = turnOf(child)
  if (turn === 'oblique') return
  const turned = turn === 'quarter'
  const axes = [
    ['HORIZONTAL', turned ? 'height' : 'width', child.relativeWidth],
    ['VERTICAL', turned ? 'width' : 'height', child.relativeHeight]
  ] as const
  for (const [axis, key, relative] of axes) {
    if (!relative) continue
    if (relative.basis === 'PARENT' && !turned) {
      item.style[key] = `${relative.percent}%`
      // A share past what a layout value carries stops there, or at the layer's own maximum.
      const cap = key === 'width' ? 'maxWidth' : 'maxHeight'
      item.style[cap] = Math.min(child[cap] ?? MAX_LAYOUT_LENGTH, MAX_LAYOUT_LENGTH)
      continue
    }
    const basis = relativeBasisSize(graph, child, axis, relative.basis)
    if (basis !== undefined) item.style[key] = resolveRelativeSize(relative, basis)
  }
  keepRatioToShare(item, graph, child, turned)
}

/**
 * A locked ratio follows a layer's one relative side, as it follows Fill: the fixed side takes
 * the ratio. A layer relative on both sides keeps them apart, and one hugging or filling its
 * other side keeps that sizing.
 */
function keepRatioToShare(
  item: LayoutNode,
  graph: SceneGraph,
  child: SceneNode,
  turned: boolean
): void {
  if (Boolean(child.relativeWidth) === Boolean(child.relativeHeight)) return
  const ratio = enforcedAspectRatio(child)
  const parent = child.parentId ? graph.getNode(child.parentId) : undefined
  if (ratio === null || !parent) return
  const follower = child.relativeWidth ? 'VERTICAL' : 'HORIZONTAL'
  if (layoutSizingInParent(parent, child, follower) !== 'FIXED') return
  // A child turned a quarter lays its own width out as the box's height.
  item.style.aspectRatio = turned ? 1 / ratio : ratio
  const followsWidth = (follower === 'HORIZONTAL') !== turned
  item.style[followsWidth ? 'width' : 'height'] = 'auto'
  // The ratio may stretch the follower past what a layout value carries, or past the maximum
  // the layer sets on that side of its own.
  const own = follower === 'HORIZONTAL' ? child.maxWidth : child.maxHeight
  item.style[followsWidth ? 'maxWidth' : 'maxHeight'] = Math.min(
    own ?? MAX_LAYOUT_LENGTH,
    MAX_LAYOUT_LENGTH
  )
}

export function configureNonTextLeaf(
  item: LayoutNode,
  child: SceneNode,
  isRow: boolean,
  stretchCross: boolean
): void {
  const w = child.width
  const h = child.height

  if (child.layoutGrow > 0) {
    item.style.flexGrow = child.layoutGrow
    if (!stretchCross) {
      if (isRow) item.style.height = h
      else item.style.width = w
    }
  } else {
    if (isRow) {
      item.style.width = w
      if (!stretchCross) item.style.height = h
    } else {
      item.style.height = h
      if (!stretchCross) item.style.width = w
    }
  }
}

/**
 * A locked aspect ratio sizes the axis Fill does not drive, as Figma lays it out: Fill along the
 * parent's primary axis drives when set, else Fill across it, and the other axis follows even past
 * the parent's edge. An axis that hugs keeps its own size.
 */
export function applyLockedAspectRatio(
  layoutNode: LayoutNode,
  node: SceneNode,
  parent: SceneNode
): void {
  const ratio = enforcedAspectRatio(node)
  if (ratio === null) return
  const width = layoutSizingInParent(parent, node, 'HORIZONTAL')
  const height = layoutSizingInParent(parent, node, 'VERTICAL')
  const primaryIsWidth = parent.layoutMode !== 'VERTICAL'
  const primary = primaryIsWidth ? width : height
  const cross = primaryIsWidth ? height : width
  let drivesWidth: boolean
  if (primary === 'FILL') drivesWidth = primaryIsWidth
  else if (cross === 'FILL') drivesWidth = !primaryIsWidth
  else return
  if ((drivesWidth ? height : width) === 'HUG') return
  layoutNode.style.aspectRatio = ratio
  if (drivesWidth) layoutNode.style.height = 'auto'
  else layoutNode.style.width = 'auto'
  // The ratio sizes the parent's cross axis over Fill across it, where CSS stretches instead, and
  // Figma centers the box in the room the Fill takes (`ratioRoomShift` moves it into a capped one).
  const followsAcross = drivesWidth === primaryIsWidth
  const alignSelf =
    layoutNode.style.alignSelf ?? (stretchesAcross(node, parent) ? 'stretch' : undefined)
  if (followsAcross && alignSelf === 'stretch') layoutNode.style.alignSelf = 'center'
}

/**
 * How far across a locked ratio's box moves from the middle of its parent, sized across by the
 * ratio over Fill: Figma centers it in the room the Fill takes, which a maximum size caps and the
 * parent's alignment places (50, 200, and 350 for a 200 px box capped at 300 in a 600 px column,
 * for MIN, CENTER, and MAX). `inner` is the parent's size across inside its padding.
 */
export function ratioRoomShift(
  layoutNode: LayoutNode,
  child: SceneNode,
  parent: SceneNode,
  inner: number
): number {
  if (layoutNode.style.aspectRatio === undefined || layoutNode.style.alignSelf !== 'center')
    return 0
  if (parent.layoutMode !== 'HORIZONTAL' && parent.layoutMode !== 'VERTICAL') return 0
  // Wrapped, the box is centered in its own line, as Figma does once the children take two lines.
  if (parent.layoutWrap === 'WRAP') return 0
  if (!stretchesAcross(child, parent)) return 0
  const across = parent.layoutMode === 'VERTICAL' ? 'width' : 'height'
  if (layoutNode.style[across] !== 'auto') return 0
  const cap = across === 'width' ? child.maxWidth : child.maxHeight
  if (cap === null || cap >= inner) return 0
  const room = (inner - cap) / 2
  if (parent.counterAxisAlign === 'MIN') return -room
  if (parent.counterAxisAlign === 'MAX') return room
  return 0
}

/**
 * Whether an auto layout parent has a size of its own across: fixed or filling there, or hugging
 * but holding its size or stretched by its own parent. A parent that hugs its children is as wide
 * as they are.
 */
export function parentSizedAcross(graph: SceneGraph, parent: SceneNode): boolean {
  if (parent.counterAxisSizing !== 'HUG') return true
  const across = parent.layoutMode === 'VERTICAL' ? 'width' : 'height'
  return (
    heldHugAxes(graph, parent).includes(across) || parentStretchedAxis(graph, parent) === across
  )
}

/**
 * A child that fills its parent across, capped by a maximum size there, sits where the parent's
 * alignment puts the children, as Figma lays it out: CSS's stretch clamps it and keeps it at the
 * start whatever the alignment. Only a parent with a size across has the room it fills, which
 * `sizedAcross` says, asked once per parent and only for a capped child.
 */
export function alignCappedFill(
  layoutNode: LayoutNode,
  child: SceneNode,
  parent: SceneNode,
  sizedAcross: () => boolean
): void {
  if (!stretchesAcross(child, parent)) return
  const across = parent.layoutMode === 'VERTICAL' ? 'width' : 'height'
  const cap = across === 'width' ? child.maxWidth : child.maxHeight
  if (cap === null) return
  // A locked ratio that sizes the axis from the other keeps sizing it.
  if (layoutNode.style.aspectRatio !== undefined && layoutNode.style[across] === 'auto') return
  const align = mapAlign(parent.counterAxisAlign)
  if (align === 'stretch' || align === 'baseline' || align === 'flex-start') return
  if (!sizedAcross()) return
  layoutNode.style[across] = '100%'
  layoutNode.style.alignSelf = align
}

export function applyMinMaxConstraints(layoutNode: LayoutNode, node: SceneNode): void {
  if (node.minWidth != null) layoutNode.style.minWidth = node.minWidth
  if (node.maxWidth != null) layoutNode.style.maxWidth = node.maxWidth
  if (node.minHeight != null) layoutNode.style.minHeight = node.minHeight
  if (node.maxHeight != null) layoutNode.style.maxHeight = node.maxHeight
}

export function mapGridTrack(track: GridTrack): LayoutTrack {
  switch (track.sizing) {
    case 'FR':
      return `${track.value}fr`
    case 'FIXED':
      return track.value
    default:
      return 'auto'
  }
}

export function mapJustify(align: string): AlignContent {
  switch (align) {
    case 'CENTER':
      return 'center'
    case 'MAX':
      return 'flex-end'
    case 'SPACE_BETWEEN':
      return 'space-between'
    default:
      return 'flex-start'
  }
}

export function mapAlign(align: string): AlignItems {
  switch (align) {
    case 'CENTER':
      return 'center'
    case 'MAX':
      return 'flex-end'
    case 'STRETCH':
      return 'stretch'
    case 'BASELINE':
      return 'baseline'
    default:
      return 'flex-start'
  }
}

export function mapAlignSelf(alignSelf: string): AlignItems | null {
  switch (alignSelf) {
    case 'MIN':
      return 'flex-start'
    case 'CENTER':
      return 'center'
    case 'MAX':
      return 'flex-end'
    case 'STRETCH':
      return 'stretch'
    case 'BASELINE':
      return 'baseline'
    default:
      return null
  }
}

/** Whether a child stretches across its auto layout parent, by its own alignment or the parent's. */
export function stretchesAcross(child: SceneNode, parent: SceneNode): boolean {
  return (
    child.layoutAlignSelf === 'STRETCH' ||
    (child.layoutAlignSelf === 'AUTO' && parent.counterAxisAlign === 'STRETCH')
  )
}

export function parentStretchedAxis(
  graph: SceneGraph,
  frame: SceneNode
): 'width' | 'height' | null {
  const parent = flexParentOf(graph, frame)
  if (!parent || !stretchesAcross(frame, parent)) {
    return null
  }
  return ownAxisAlong(frame, parent.layoutMode === 'VERTICAL' ? 'width' : 'height')
}

export function turnedFrameGrownAxis(
  graph: SceneGraph,
  frame: SceneNode
): 'width' | 'height' | null {
  if (frame.layoutGrow <= 0 || turnOf(frame) !== 'quarter') {
    return null
  }
  const parent = flexParentOf(graph, frame)
  if (!parent) {
    return null
  }
  const column = parent.layoutMode === 'VERTICAL'
  if (layoutSizing(graph, parent, column ? 'VERTICAL' : 'HORIZONTAL') === 'HUG') {
    return null
  }
  return ownAxisAlong(frame, column ? 'height' : 'width')
}

function flexParentOf(graph: SceneGraph, frame: SceneNode): SceneNode | null {
  const parent = frame.parentId ? graph.getNode(frame.parentId) : undefined
  if (!parent || frame.layoutPositioning === 'ABSOLUTE') return null
  if (parent.layoutMode !== 'HORIZONTAL' && parent.layoutMode !== 'VERTICAL') return null
  return parent
}
