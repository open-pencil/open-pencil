import type { LayoutSizing, SceneGraph, SceneNode } from '@open-pencil/scene-graph'
import { computeAccurateBounds } from '@open-pencil/scene-graph/geometry'
import { layoutSizing, layoutSizingInParent } from '@open-pencil/scene-graph/layout'
import type { LayoutNode } from '@open-pencil/taffy'

import { derivedMainAxisFitsParent } from './fills-parent'
import { keepsOwnAxes } from './turn/kind'

type Axis = 'width' | 'height'

/**
 * A Fill child along the axis its parent hugs keeps its own size there, as Figma lays it out: the
 * parent hugs the child as it is, and neither collapses to nothing.
 */
export function asLaidOutIn(graph: SceneGraph, child: SceneNode, parent: SceneNode): SceneNode {
  if (child.layoutGrow <= 0) return child
  if (parent.layoutMode !== 'HORIZONTAL' && parent.layoutMode !== 'VERTICAL') return child
  return layoutSizing(graph, parent, parent.layoutMode) === 'HUG'
    ? { ...child, layoutGrow: 0 }
    : child
}

/**
 * Figma resizes a line or vector by scaling its geometry, so one with no extent along an axis
 * keeps none there: it neither fills that axis nor stretches across it, and sits where its
 * parent aligns the other children.
 */
export function asFlatLeaf(child: SceneNode, parent: SceneNode): SceneNode {
  if (child.type !== 'LINE' && child.type !== 'VECTOR') return child
  if (!keepsOwnAxes(child)) {
    return child
  }
  const isRow = parent.layoutMode === 'HORIZONTAL'
  const main = isRow ? child.width : child.height
  const cross = isRow ? child.height : child.width
  if (main !== 0 && cross !== 0) return child
  const [mainExtent, crossExtent] = geometryExtents(child, isRow)
  const flatMain = main === 0 && mainExtent === 0
  const flatCross = cross === 0 && crossExtent === 0
  if (!flatMain && !flatCross) return child
  const align = parent.counterAxisAlign === 'STRETCH' ? 'MIN' : parent.counterAxisAlign
  return {
    ...child,
    layoutGrow: flatMain ? 0 : child.layoutGrow,
    layoutAlignSelf: flatCross ? align : child.layoutAlignSelf
  }
}

/** The least size Figma lays a layer out at on an axis it fills. */
const FILL_MIN_SIZE = 1

/**
 * A layer keeps 1 px on each axis it fills, as Figma lays it out: past its parent's room, as when
 * the parent is narrower than its padding, and over a smaller minimum of its own. A flat line or
 * vector does not fill its flat axis, so it keeps no size there.
 */
export function holdFillMinimum(item: LayoutNode, child: SceneNode, parent: SceneNode): void {
  const sized = asFlatLeaf(child, parent)
  for (const [axis, key] of [
    ['HORIZONTAL', 'minWidth'],
    ['VERTICAL', 'minHeight']
  ] as const) {
    if (layoutSizingInParent(parent, sized, axis) !== 'FILL') continue
    const min = item.style[key]
    item.style[key] = typeof min === 'number' ? Math.max(min, FILL_MIN_SIZE) : FILL_MIN_SIZE
  }
}

/**
 * How far a vector's own geometry reaches along its parent's main and cross axes. A layout pass
 * can leave a Fill vector at no size, as when its parent is first laid out at a fallback size too
 * small for its padding; its geometry still has extent there, so it is not a flat line and fills
 * again once its parent has room.
 */
function geometryExtents(child: SceneNode, isRow: boolean): [number, number] {
  const network = child.vectorNetwork
  if (!network || network.vertices.length === 0) return [0, 0]
  // A curve reaches past its points, so a curve between points on one line is not flat.
  const { width, height } = computeAccurateBounds(network)
  return isRow ? [width, height] : [height, width]
}

/** The fields that set how a layer sizes in its parent's layout. */
const SIZING_FIELDS: ReadonlySet<string> = new Set([
  'layoutGrow',
  'layoutAlignSelf',
  'primaryAxisSizing',
  'counterAxisSizing'
])

/**
 * A fixed-size child that fills across a hugging parent counts toward the hug with the size it
 * has, as files Figma saved were laid out: the parent is at least as wide as the child was. Once
 * Fill is set by an edit, the child counts only with its content, as Figma lays it out then.
 */
export function fillKeepsSizeInHuggingParent(
  child: SceneNode,
  parent: SceneNode,
  axis: Axis
): boolean {
  return (
    parent.counterAxisSizing === 'HUG' &&
    ownAxisSizing(child, axis) === 'FIXED' &&
    !child.source.editedFields.some((field) => SIZING_FIELDS.has(field))
  )
}

/** An auto-layout frame's own sizing along a screen axis, before any fill from its parent. */
export function ownAxisSizing(child: SceneNode, axis: Axis): SceneNode['primaryAxisSizing'] {
  return child[ownAxisSizingField(child, axis)]
}

export function ownAxisSizingField(
  child: SceneNode,
  axis: Axis
): 'primaryAxisSizing' | 'counterAxisSizing' {
  const childPrimary = child.layoutMode === 'VERTICAL' ? 'height' : 'width'
  return axis === childPrimary ? 'primaryAxisSizing' : 'counterAxisSizing'
}

export function setMainAxisSizing(
  layoutNode: LayoutNode,
  axis: Axis,
  sizing: LayoutSizing,
  fixedValue: number,
  grow: number
): void {
  if (grow > 0) {
    layoutNode.style.flexGrow = grow
    layoutNode.style.flexShrink = 1
    layoutNode.style.flexBasis = 0
    return
  }

  switch (sizing) {
    case 'FIXED':
      if (axis === 'width') layoutNode.style.width = fixedValue
      else layoutNode.style.height = fixedValue
      break
    case 'HUG':
      break
    case 'FILL':
      layoutNode.style.flexGrow = 1
      layoutNode.style.flexShrink = 1
      layoutNode.style.flexBasis = 0
      break
  }
}

export function setCrossAxisSizing(
  layoutNode: LayoutNode,
  axis: Axis,
  sizing: LayoutSizing,
  fixedValue: number,
  fillKeepsSize = false
): void {
  switch (sizing) {
    case 'FIXED':
      if (axis === 'width') layoutNode.style.width = fixedValue
      else layoutNode.style.height = fixedValue
      break
    case 'HUG':
      break
    case 'FILL':
      layoutNode.style.alignSelf = 'stretch'
      if (fillKeepsSize) {
        if (axis === 'width') layoutNode.style.minWidth = fixedValue
        else layoutNode.style.minHeight = fixedValue
      }
      break
  }
}

export function configureAutoLayoutChildSizing(
  item: LayoutNode,
  child: SceneNode,
  parent: SceneNode,
  graph: SceneGraph,
  widthSizing: LayoutSizing,
  heightSizing: LayoutSizing
): void {
  const isParentRow = parent.layoutMode === 'HORIZONTAL'
  const fixedDerivedMainAxis = isParentRow
    ? derivedMainAxisFitsParent(graph, parent, child, 'width')
    : derivedMainAxisFitsParent(graph, parent, child, 'height')

  if (isParentRow) {
    if (fixedDerivedMainAxis) item.style.width = child.derivedLayout?.width ?? child.width
    else setMainAxisSizing(item, 'width', widthSizing, child.width, child.layoutGrow)
    const keepsSize = fillKeepsSizeInHuggingParent(child, parent, 'height')
    setCrossAxisSizing(item, 'height', heightSizing, child.height, keepsSize)
    return
  }

  const keepsSize = fillKeepsSizeInHuggingParent(child, parent, 'width')
  setCrossAxisSizing(item, 'width', widthSizing, child.width, keepsSize)
  if (fixedDerivedMainAxis) item.style.height = child.derivedLayout?.height ?? child.height
  else setMainAxisSizing(item, 'height', heightSizing, child.height, child.layoutGrow)
}

export function axesSizedByOwnLayout(frame: SceneNode): { width: boolean; height: boolean } {
  if (frame.layoutMode === 'NONE') {
    return { width: false, height: false }
  }
  if (frame.layoutMode === 'GRID') {
    return { width: false, height: frame.gridTemplateRows.length === 0 }
  }
  const row = frame.layoutMode === 'HORIZONTAL'
  return {
    width: (row ? frame.primaryAxisSizing : frame.counterAxisSizing) === 'HUG',
    height: (row ? frame.counterAxisSizing : frame.primaryAxisSizing) === 'HUG'
  }
}
