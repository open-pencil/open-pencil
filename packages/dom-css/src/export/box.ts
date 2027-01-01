import { uniq } from 'es-toolkit'
import { round } from 'es-toolkit/math'

import type { SceneGraph, SceneNode } from '@open-pencil/scene-graph'
import { keepsOwnAxes } from '@open-pencil/scene-graph/layout'
import { smoothedCorners, type SmoothCornerKey } from '@open-pencil/scene-graph/paths'
import { paintsOverFlat } from '@open-pencil/scene-graph/transform3d'

import { cssCorner } from '../corner-shape'
import { whenSupported } from '../supports'
import type { DesignStyleDeclaration } from '../types'
import { alignToCSS } from './flex'
import { addCellAlignment, addGridPlacement } from './grid'
import type { FieldCSS } from './paint-style'
import { addPositioning, cappedStretch, placement } from './position'
import { addSize, addSizeConstraints, stretches } from './size'
import { addOverlapMargin } from './spacing'
import { addTransform, addTurnedRoom } from './turn'

const px = (value: number) => `${value}px`

type CornerField = 'topLeftRadius' | 'topRightRadius' | 'bottomRightRadius' | 'bottomLeftRadius'

const CORNERS = [
  ['border-top-left-radius', 'topLeftRadius', 'topLeft'],
  ['border-top-right-radius', 'topRightRadius', 'topRight'],
  ['border-bottom-right-radius', 'bottomRightRadius', 'bottomRight'],
  ['border-bottom-left-radius', 'bottomLeftRadius', 'bottomLeft']
] as const satisfies readonly (readonly [string, CornerField, SmoothCornerKey])[]

/**
 * A radius as CSS writes it, scaled for a smoothed corner. A radius bound to a variable stays
 * bound, scaled in a `calc()`.
 */
function radiusCSS(css: FieldCSS, field: string, radius: number, corner: FittedCorner): string {
  // A radius Figma shrank to fit its edges is no longer the variable's value.
  if (corner.radius !== radius) return px(round(corner.radius * corner.scale, 2))
  const own = css(field, px(radius))
  if (corner.scale === 1) return own
  const { scale } = corner
  return own === px(radius) ? px(round(radius * scale, 2)) : `calc(${own} * ${round(scale, 3)})`
}

/** A corner as the export writes it: the radius Figma draws it with, its CSS scale, and its K. */
type FittedCorner = { radius: number; scale: number; k: number }

/** A `superellipse()` K as `corner-shape` writes it: `round` for a corner drawn round. */
function cornerShapeCSS(k: number): string {
  return k <= 1 ? 'round' : `superellipse(${round(k, 3)})`
}

/**
 * A layer's corners. Every browser takes the layer's radius; one with `corner-shape` also takes
 * the larger `border-radius` and the shape that draw a smoothed corner closest to Figma's
 * (`../corner-shape.ts`, `../supports.ts`).
 */
export function addCornerRadii(
  style: DesignStyleDeclaration,
  node: SceneNode,
  css: FieldCSS
): void {
  if (node.type === 'ELLIPSE') {
    style['border-radius'] = '50%'
    return
  }
  const smoothed = node.cornerSmoothing > 0 ? smoothedCorners(node, node.width, node.height) : null
  const shapeOf = (corner: SmoothCornerKey, radius: number): FittedCorner => {
    const fitted = smoothed?.[corner]
    if (!fitted || fitted.radius <= 0) return { radius, scale: 1, k: 1 }
    const { radius: scale, k } = cssCorner(1, fitted.smoothing)
    return { radius: fitted.radius, scale, k }
  }
  if (node.independentCorners) {
    const corners = CORNERS.map(([property, field, corner]) => {
      const radius = node[field]
      if (radius > 0) style[property] = css(field, px(radius))
      return { property, field, radius, shape: shapeOf(corner, radius) }
    })
    const shapes = corners.map(({ shape }) => cornerShapeCSS(shape.k))
    if (shapes.every((shape) => shape === 'round')) return
    for (const { property, field, radius, shape } of corners)
      if (radius > 0) style[whenSupported(property)] = radiusCSS(css, field, radius, shape)
    style[whenSupported('corner-shape')] = uniq(shapes).length === 1 ? shapes[0] : shapes.join(' ')
    return
  }

  if (node.cornerRadius <= 0) return
  const shape = shapeOf('topLeft', node.cornerRadius)
  style['border-radius'] = css('cornerRadius', px(node.cornerRadius))
  if (shape.k <= 1) return
  style[whenSupported('border-radius')] = radiusCSS(css, 'cornerRadius', node.cornerRadius, shape)
  style[whenSupported('corner-shape')] = cornerShapeCSS(shape.k)
}

/** Whether something other than its children may set the height of a column. */
function heightIsLimited(column: SceneNode): boolean {
  return (
    column.primaryAxisSizing !== 'HUG' ||
    column.maxHeight !== null ||
    column.layoutGrow > 0 ||
    column.layoutAlignSelf === 'STRETCH' ||
    column.verticalConstraint === 'STRETCH' ||
    column.verticalConstraint === 'SCALE'
  )
}

/**
 * Whether flexbox could shrink a layer where auto layout lets it overflow: auto layout shrinks
 * only layers that fill. A column as tall as its children never runs out of height, so they need
 * no say.
 */
function keepsSize(node: SceneNode, parent: SceneNode): boolean {
  if (node.layoutPositioning === 'ABSOLUTE' || node.layoutGrow > 0) return false
  if (parent.layoutMode === 'HORIZONTAL') return true
  return parent.layoutMode === 'VERTICAL' && heightIsLimited(parent)
}

/** Styles a node takes from its parent's layout, where it aligns in it, and its own rotation. */
export function addLayoutChild(
  style: DesignStyleDeclaration,
  graph: SceneGraph,
  node: SceneNode,
  parent: SceneNode | undefined
): void {
  // A text layer stretches across its flow as a frame does.
  const capped = cappedStretch(node, parent)
  const inFlow = parent && placement(node, parent) === null
  // A layer turned off its parent's axes keeps the size layout gave it, which CSS cannot fill.
  const fills = !inFlow || keepsOwnAxes(node)
  const alignSelf =
    fills || node.layoutAlignSelf !== 'STRETCH' ? alignToCSS(node.layoutAlignSelf) : undefined
  if (capped) style[capped] = '100%'
  else if (alignSelf) style['align-self'] = alignSelf
  if (parent?.layoutMode === 'GRID') {
    addGridPlacement(style, node)
    if (inFlow) addCellAlignment(style, node, (axis) => stretches(node, parent, axis))
  } else if (parent && parent.layoutMode !== 'NONE' && node.layoutGrow > 0 && fills)
    style['flex-grow'] = '1'
  addOverlapMargin(style, graph, node, parent)
  if (inFlow) addTurnedRoom(style, node)
  if (parent && (keepsSize(node, parent) || (inFlow && !fills))) style['flex-shrink'] = '0'
  addTransform(style, node)
  if (paintsOverFlat(graph, node)) style['z-index'] = '1'
}

const SIZE_PROPERTIES = ['width', 'height', 'min-width', 'max-width', 'min-height', 'max-height']

/**
 * A layer's size includes its padding and stroke, as auto layout measures it. CSS sizes the
 * content box unless told otherwise, so a sized box with padding or a border says so.
 */
export function addBoxSizing(style: DesignStyleDeclaration): void {
  const sized = SIZE_PROPERTIES.some((property) => Object.hasOwn(style, property))
  const boxed = Object.keys(style).some(
    (property) =>
      property.startsWith('padding') ||
      (property.startsWith('border') && !property.endsWith('radius'))
  )
  if (sized && boxed) style['box-sizing'] = 'border-box'
}

/** A layer's size, its limits, and where it is placed: what every layer's style starts from. */
export function layerBox(
  graph: SceneGraph,
  node: SceneNode,
  parent: SceneNode | undefined,
  css: FieldCSS,
  preview: boolean
): DesignStyleDeclaration {
  const style: DesignStyleDeclaration = {}
  addSize(style, graph, node, parent, css, preview)
  addPositioning(style, graph, node, parent, preview, css)
  addSizeConstraints(style, graph, node, parent, css)
  return style
}
