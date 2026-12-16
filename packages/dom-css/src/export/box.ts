import { compact } from 'es-toolkit'
import { round } from 'es-toolkit/math'

import type { SceneGraph, SceneNode } from '@open-pencil/scene-graph'

import type { DesignStyleDeclaration } from '../types'
import { alignToCSS } from './flex'
import { addGridPlacement } from './grid'
import type { FieldCSS } from './paint-style'
import { addPositioning, cappedStretch } from './position'
import { addSize, addSizeConstraints } from './size'
import { addOverlapMargin } from './spacing'

const px = (value: number) => `${value}px`

export function addCornerRadii(
  style: DesignStyleDeclaration,
  node: SceneNode,
  css: FieldCSS
): void {
  if (node.type === 'ELLIPSE') {
    style['border-radius'] = '50%'
    return
  }
  if (node.independentCorners) {
    const corners = [
      ['border-top-left-radius', 'topLeftRadius', node.topLeftRadius],
      ['border-top-right-radius', 'topRightRadius', node.topRightRadius],
      ['border-bottom-right-radius', 'bottomRightRadius', node.bottomRightRadius],
      ['border-bottom-left-radius', 'bottomLeftRadius', node.bottomLeftRadius]
    ] as const
    for (const [property, field, radius] of corners)
      if (radius > 0) style[property] = css(field, px(radius))
    return
  }

  if (node.cornerRadius > 0) style['border-radius'] = css('cornerRadius', px(node.cornerRadius))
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

function rotateCSS(node: SceneNode): string {
  return node.rotation === 0 ? '' : `rotate(${node.rotation}deg)`
}

/** A layer's skew, shortened down its y axis since CSS lengthens the axis it leans. */
export function skewCSS(node: SceneNode): string {
  if (node.skew === 0) return ''
  const shortened = round(Math.cos((node.skew * Math.PI) / 180), 6)
  return `skewX(${node.skew}deg) scaleY(${shortened})`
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
  const alignSelf = alignToCSS(node.layoutAlignSelf)
  if (capped) style[capped] = '100%'
  else if (alignSelf) style['align-self'] = alignSelf
  if (parent?.layoutMode === 'GRID') addGridPlacement(style, node)
  else if (parent && parent.layoutMode !== 'NONE' && node.layoutGrow > 0) style['flex-grow'] = '1'
  addOverlapMargin(style, graph, node, parent)
  if (parent && keepsSize(node, parent)) style['flex-shrink'] = '0'
  const transform = compact([rotateCSS(node), skewCSS(node)]).join(' ')
  if (transform) style.transform = transform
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
  addSizeConstraints(style, node, css)
  return style
}
