import valueParser from 'postcss-value-parser'

import type { Fill, SceneNode, Stroke } from '@open-pencil/scene-graph'
import { PILL_RADIUS } from '@open-pencil/scene-graph/corners'
import {
  dimension,
  parseCSSAspectRatio,
  parseCSSNumber,
  parseCSSShadows,
  splitCSSValue
} from '@open-pencil/scene-graph/css'
import type { Size } from '@open-pencil/scene-graph/primitives'
import { maxOf } from '@open-pencil/std/arrays'

import { figmaCorner } from '../corner-shape'
import type { DesignElement, DesignStyleDeclaration } from '../types'
import { anyCSSColor, colorToFillFromCSS, colorToStrokeFromCSS, pickStyle } from './css-values'

function firstCSSNumber(style: DesignStyleDeclaration, ...properties: string[]): number | null {
  for (const property of properties) {
    const parsed = parseCSSNumber(pickStyle(style, property))
    if (parsed !== null) return parsed
  }
  return null
}

export function fillsFromStyle(style: DesignStyleDeclaration, property: string): Fill[] {
  return colorToFillFromCSS(pickStyle(style, property))
}

export function setNodeBox(node: SceneNode, style: DesignStyleDeclaration): void {
  const width = firstCSSNumber(style, 'width')
  const height = firstCSSNumber(style, 'height')
  const minWidth = firstCSSNumber(style, 'min-width')
  const maxWidth = firstCSSNumber(style, 'max-width')
  const minHeight = firstCSSNumber(style, 'min-height')
  const maxHeight = firstCSSNumber(style, 'max-height')
  if (width !== null) node.width = width
  if (height !== null) node.height = height
  const aspect = parseCSSAspectRatio(pickStyle(style, 'aspect-ratio'))
  if (aspect && (width === null) !== (height === null)) {
    // The ratio sizes the box `box-sizing` names, or the content box beside `auto`.
    const insets =
      aspect.auto && pickStyle(style, 'box-sizing')?.trim() === 'border-box'
        ? contentInsets(style)
        : { top: 0, right: 0, bottom: 0, left: 0 }
    const across = insets.left + insets.right
    const down = insets.top + insets.bottom
    // Padding and borders wider than the box leave an empty content box, as CSS floors it.
    if (width !== null) node.height = Math.max(0, width - across) / aspect.ratio + down
    if (height !== null) node.width = Math.max(0, height - down) * aspect.ratio + across
  }
  if (minWidth !== null) node.minWidth = minWidth
  if (maxWidth !== null) node.maxWidth = maxWidth
  if (minHeight !== null) node.minHeight = minHeight
  if (maxHeight !== null) node.maxHeight = maxHeight
}

type BorderSide = 'top' | 'right' | 'bottom' | 'left'

const BORDER_SIDES: readonly BorderSide[] = ['top', 'right', 'bottom', 'left']

/**
 * Which of a one- to four-value box shorthand's values each side takes, as CSS assigns them:
 * top, right, bottom, left, with a missing value repeating the opposite side's.
 */
const SHORTHAND_VALUE_INDEX: Record<BorderSide, readonly number[]> = {
  top: [0, 0, 0, 0],
  right: [0, 1, 1, 1],
  bottom: [0, 0, 2, 2],
  left: [0, 1, 1, 3]
}

/** A side's own value, or the side's value in a one- to four-value box shorthand. */
function sideValue(
  style: DesignStyleDeclaration,
  longhand: string,
  shorthand: string,
  side: BorderSide
): string | undefined {
  const own = pickStyle(style, longhand)
  if (own !== undefined) return own
  const values = splitCSSValue(pickStyle(style, shorthand) ?? '')
  if (values.length === 0 || values.length > 4) return undefined
  return values[SHORTHAND_VALUE_INDEX[side][values.length - 1]]
}

/** A side's own border style, or its value in the `border-style` shorthand. */
function sideStyle(style: DesignStyleDeclaration, side: BorderSide): string | undefined {
  return sideValue(style, `border-${side}-style`, 'border-style', side)
}

/**
 * Whether a side's border is drawn: its style is neither `none`, CSS's default, nor `hidden`,
 * and it has a width, as a reset such as `* { border: 0 solid }` styles every side without
 * drawing any. A side with no width given is drawn, as `border: solid` gives it `medium`.
 */
function paints(style: DesignStyleDeclaration, side: BorderSide): boolean {
  const value = sideStyle(style, side)
  if (value === undefined || value === 'none' || value === 'hidden') return false
  const width = parseCSSNumber(sideValue(style, `border-${side}-width`, 'border-width', side))
  return width === null || width > 0
}

/** The sides whose borders are drawn, in CSS order. */
function paintedSides(style: DesignStyleDeclaration): BorderSide[] {
  return BORDER_SIDES.filter((side) => paints(style, side))
}

/** The property that colors the first side whose border is drawn. */
export function firstStrokeProperty(style: DesignStyleDeclaration): string | null {
  const side = paintedSides(style).at(0)
  return side ? `border-${side}-color` : null
}

/** The color of the first side whose border is drawn, or the shorthand's. */
export function firstStrokeColor(style: DesignStyleDeclaration) {
  const side = paintedSides(style).at(0)
  return (
    (side && pickStyle(style, `border-${side}-color`)) ??
    pickStyle(style, 'border-color') ??
    pickStyle(style, 'border-top-color')
  )
}

export function strokeWeightFromStyle(style: DesignStyleDeclaration) {
  const borderWidth = firstCSSNumber(style, 'border-width')
  if (borderWidth !== null) return borderWidth

  const sideWeights = [
    firstCSSNumber(style, 'border-top-width'),
    firstCSSNumber(style, 'border-right-width'),
    firstCSSNumber(style, 'border-bottom-width'),
    firstCSSNumber(style, 'border-left-width')
  ].filter((weight): weight is number => weight !== null)
  if (sideWeights.length === 0) return null
  return maxOf(sideWeights)
}

/** Whether a box paints a background of its own: a color that shows, or an image. */
export function paintsBackground(style: DesignStyleDeclaration): boolean {
  return (
    fillsFromStyle(style, 'background-color').length > 0 ||
    (pickStyle(style, 'background-image')?.trim() ?? 'none') !== 'none'
  )
}

/** CSS's `medium` border width, which a border with a style and no width has. */
const MEDIUM_BORDER = 3

function borderWidth(style: DesignStyleDeclaration, side: BorderSide): number {
  const width = sideValue(style, `border-${side}-width`, 'border-width', side)
  return parseCSSNumber(width) ?? MEDIUM_BORDER
}

/**
 * Whether the element's border paints nothing in any mode it was styled in: it has a style and a
 * width, but is transparent in each, as `border border-transparent` keeps the room for a border
 * another variant shows.
 */
export function hasInvisibleBorder(element: DesignElement, style: DesignStyleDeclaration): boolean {
  const sides = paintedSides(style)
  if (sides.length === 0) return false
  const styles = [style, ...(element.modes ?? []).map((mode) => mode.computedStyle)]
  return styles.every(
    (each) =>
      each !== undefined &&
      sides.every((side) => {
        const color = sideValue(each, `border-${side}-color`, 'border-color', side)
        return anyCSSColor(color)?.a === 0
      })
  )
}

/** Whether the element draws a border in some mode it was styled in. */
export function drawsBorder(element: DesignElement, style: DesignStyleDeclaration): boolean {
  return hasBorder(style) && !hasInvisibleBorder(element, style)
}

/** Adds an invisible border's widths to the padding, as the room CSS gives it inside the box. */
export function padForBorder(node: SceneNode, style: DesignStyleDeclaration): void {
  const sides = new Set(paintedSides(style))
  const width = (side: BorderSide) => (sides.has(side) ? borderWidth(style, side) : 0)
  node.paddingTop += width('top')
  node.paddingRight += width('right')
  node.paddingBottom += width('bottom')
  node.paddingLeft += width('left')
}

/** Whether a style gives a side of its box a border of a color that shows. */
function paintsBorder(style: DesignStyleDeclaration): boolean {
  return paintedSides(style).some(
    (side) => anyCSSColor(sideValue(style, `border-${side}-color`, 'border-color', side))?.a !== 0
  )
}

/** Whether a box draws anything of its own: a background, a border, or a shadow. */
export function paintsBox(style: DesignStyleDeclaration): boolean {
  return (
    paintsBackground(style) ||
    paintsBorder(style) ||
    parseCSSShadows(pickStyle(style, 'box-shadow'), 'srgb').length > 0
  )
}

/** Whether a box clips what it holds: any overflow but `visible` does, on either axis. */
export function clipsOverflow(style: DesignStyleDeclaration): boolean {
  return ['overflow', 'overflow-x', 'overflow-y'].some((property) =>
    splitCSSValue(pickStyle(style, property) ?? 'visible').some((part) => part !== 'visible')
  )
}

/**
 * Whether the element has a border on any side: a side needs a style other than `none`, its CSS
 * default, or `hidden`, whatever its width and color.
 */
export function hasBorder(style: DesignStyleDeclaration): boolean {
  return paintedSides(style).length > 0
}

export function dashPatternFromCSS(style: DesignStyleDeclaration, strokeWeight: number): number[] {
  const side = paintedSides(style).at(0)
  const borderStyle = side && sideStyle(style, side)
  if (borderStyle === 'dashed') return [strokeWeight * 3, strokeWeight * 2]
  if (borderStyle === 'dotted') return [strokeWeight, strokeWeight]
  return []
}

export function setBorderWeights(
  node: SceneNode,
  style: DesignStyleDeclaration,
  stroke: Stroke
): void {
  // A side whose border is not drawn has none.
  const weight = (side: BorderSide) =>
    paints(style, side) ? (firstCSSNumber(style, `border-${side}-width`) ?? stroke.weight) : 0
  const [top, right, bottom, left] = BORDER_SIDES.map(weight)
  node.borderTopWeight = top
  node.borderRightWeight = right
  node.borderBottomWeight = bottom
  node.borderLeftWeight = left
  node.independentStrokeWeights = [top, right, bottom, left].some(
    (weight) => weight !== stroke.weight
  )
}

/**
 * A corner's radius in pixels. A percentage is of the box, across and down; a layer has one radius
 * per corner, so it takes the smaller, which turns `50%` on a square into a circle.
 */
function cornerRadiusOf(value: string | undefined, box: Size | undefined): number | null {
  const first = splitCSSValue(value ?? '').at(0)
  const percentage = first ? dimension(first) : null
  if (percentage?.unit === '%' && box) {
    return (percentage.number / 100) * Math.min(box.width, box.height)
  }
  const radius = parseCSSNumber(first)
  // CSS writes a fully round corner as an infinite radius, which computes to the largest float.
  return radius === null ? null : Math.min(radius, PILL_RADIUS)
}

/**
 * Corner radii, a percentage of `box`, the size the element was laid out at, and the smoothing a
 * `corner-shape` gives them.
 */
export function applyCornerRadii(
  node: SceneNode,
  style: DesignStyleDeclaration,
  box: Size | undefined
): void {
  applyRadii(node, style, box)
  applyCornerShape(node, style)
}

function applyRadii(node: SceneNode, style: DesignStyleDeclaration, box: Size | undefined): void {
  const radius = (property: string) => cornerRadiusOf(pickStyle(style, property), box)
  const cornerRadius = radius('border-radius')
  const topLeft = radius('border-top-left-radius')
  const topRight = radius('border-top-right-radius')
  const bottomRight = radius('border-bottom-right-radius')
  const bottomLeft = radius('border-bottom-left-radius')

  const corners = [topLeft, topRight, bottomRight, bottomLeft]
  // Computed styles report the longhands alone, four equal corners for one radius. They are what
  // the page draws, so a shorthand beside all four is the `style` attribute's, which lost.
  const reported = corners.every((corner) => corner !== null)
  const same = corners.every((corner) => corner === topLeft)
  const uniform = reported ? (same ? topLeft : null) : cornerRadius
  if (uniform !== null) node.cornerRadius = uniform
  if (corners.every((corner) => corner === null)) return

  const fallback = uniform ?? 0
  node.topLeftRadius = topLeft ?? fallback
  node.topRightRadius = topRight ?? fallback
  node.bottomRightRadius = bottomRight ?? fallback
  node.bottomLeftRadius = bottomLeft ?? fallback
  node.independentCorners = [
    node.topLeftRadius,
    node.topRightRadius,
    node.bottomRightRadius,
    node.bottomLeftRadius
  ].some((radius) => radius !== fallback)
}

/** The `superellipse()` K each `corner-shape` keyword stands for (CSS Borders 4). */
const CORNER_SHAPE_KEYWORDS = new Map<string, number>([
  ['round', 1],
  ['squircle', 2],
  ['square', Number.POSITIVE_INFINITY],
  ['bevel', 0],
  ['scoop', -1],
  ['notch', Number.NEGATIVE_INFINITY]
])

/** A corner shape's K: a keyword's or a `superellipse()`'s, null for anything else. */
function cornerShapeK(value: string): number | null {
  const keyword = CORNER_SHAPE_KEYWORDS.get(value.toLowerCase())
  if (keyword !== undefined) return keyword
  const node = valueParser(value).nodes.at(0)
  if (node?.type !== 'function' || node.value.toLowerCase() !== 'superellipse') return null
  const argument = valueParser.stringify(node.nodes).trim().toLowerCase()
  if (argument === 'infinity') return Number.POSITIVE_INFINITY
  if (argument === '-infinity') return Number.NEGATIVE_INFINITY
  return parseCSSNumber(argument)
}

const CORNER_SHAPE_LONGHANDS = [
  'corner-top-left-shape',
  'corner-top-right-shape',
  'corner-bottom-right-shape',
  'corner-bottom-left-shape'
] as const

/**
 * Each corner's shape as a K, top left, top right, bottom right, bottom left: the shorthand, which
 * spreads one to four values as `border-radius` does, then any longhand set beside it.
 */
function cornerShapes(style: DesignStyleDeclaration): (number | null)[] {
  const values = splitCSSValue(pickStyle(style, 'corner-shape') ?? '').map(cornerShapeK)
  const [topLeft = 1, topRight = topLeft, bottomRight = topLeft, bottomLeft = topRight] = values
  const spread = [topLeft, topRight, bottomRight, bottomLeft]
  return CORNER_SHAPE_LONGHANDS.map((property, index) => {
    const longhand = pickStyle(style, property)
    return longhand === undefined ? spread[index] : cornerShapeK(longhand)
  })
}

/** Whether Figma's smoothing draws a shape: a finite superellipse past round; `square` is none. */
function smooths(k: number | null): k is number {
  return k !== null && Number.isFinite(k) && k > 1
}

const roundToHundredths = (value: number) => Math.round(value * 100) / 100

/**
 * Smoothed corners from a `corner-shape`, as the CSS export writes them (`../corner-shape.ts`):
 * each corner's radius shrinks back by its own superellipse, and the layer takes the largest
 * smoothing among them, since Figma only lowers it on corners its edges leave no room for. Shapes
 * Figma cannot draw read as round corners.
 */
function applyCornerShape(node: SceneNode, style: DesignStyleDeclaration): void {
  const shapes = cornerShapes(style)
  const smoothing = maxOf(shapes.map((k) => (smooths(k) ? figmaCorner(1, k).smoothing : 0)))
  if (!(smoothing > 0)) return
  const unscale = (radius: number, k: number | null | undefined) =>
    smooths(k ?? null) ? roundToHundredths(figmaCorner(radius, k ?? 1).radius) : radius
  const [topLeft, topRight, bottomRight, bottomLeft] = shapes
  node.cornerSmoothing = roundToHundredths(smoothing)
  node.cornerRadius = unscale(node.cornerRadius, topLeft)
  node.topLeftRadius = unscale(node.topLeftRadius, topLeft)
  node.topRightRadius = unscale(node.topRightRadius, topRight)
  node.bottomRightRadius = unscale(node.bottomRightRadius, bottomRight)
  node.bottomLeftRadius = unscale(node.bottomLeftRadius, bottomLeft)
}

export function applyFlexGap(node: SceneNode, style: DesignStyleDeclaration): void {
  const gap = firstCSSNumber(style, 'gap')
  const rowGap = firstCSSNumber(style, 'row-gap')
  const columnGap = firstCSSNumber(style, 'column-gap')
  const isHorizontal = node.layoutMode === 'HORIZONTAL'
  const isWrapped = node.layoutWrap === 'WRAP'

  node.itemSpacing = (isHorizontal ? columnGap : rowGap) ?? gap ?? 0
  node.counterAxisSpacing = (isHorizontal ? rowGap : columnGap) ?? (isWrapped ? (gap ?? 0) : 0)
}

export function applyPositioning(node: SceneNode, style: DesignStyleDeclaration): void {
  const position = pickStyle(style, 'position')
  if (position === 'absolute' || position === 'fixed') node.layoutPositioning = 'ABSOLUTE'

  const left = firstCSSNumber(style, 'left')
  const top = firstCSSNumber(style, 'top')
  if (left !== null) node.x = left
  if (top !== null) node.y = top
}

/** The padding and borders between an element's border box and its content box, per side. */
export interface ContentInsets {
  top: number
  right: number
  bottom: number
  left: number
}

/** The width of each side's border that is drawn; a side whose border is not drawn has none. */
export function borderWidths(style: DesignStyleDeclaration): ContentInsets {
  const side = (name: BorderSide) =>
    paints(style, name)
      ? (parseCSSNumber(sideValue(style, `border-${name}-width`, 'border-width', name)) ?? 0)
      : 0
  return { top: side('top'), right: side('right'), bottom: side('bottom'), left: side('left') }
}

/**
 * A cell of a table with collapsed borders holds half of each, the neighbouring cell or the
 * table the other half (CSS 2.1 §17.6.2).
 */
function isCollapsedCell(style: DesignStyleDeclaration): boolean {
  return (
    pickStyle(style, 'display')?.trim() === 'table-cell' &&
    pickStyle(style, 'border-collapse')?.trim() === 'collapse'
  )
}

export function contentInsets(style: DesignStyleDeclaration): ContentInsets {
  const borders = borderWidths(style)
  const share = isCollapsedCell(style) ? 0.5 : 1
  const side = (name: BorderSide, axis: 'block' | 'inline') =>
    paddingOf(style, name, axis) + borders[name] * share
  return {
    top: side('top', 'block'),
    right: side('right', 'inline'),
    bottom: side('bottom', 'block'),
    left: side('left', 'inline')
  }
}

/**
 * What CSS adds outside an explicit size: padding and borders, unless `box-sizing: border-box`
 * puts them inside it as auto layout does.
 */
export function contentBoxExtras(style: DesignStyleDeclaration): {
  width: number
  height: number
} {
  if (pickStyle(style, 'box-sizing')?.trim() === 'border-box') return { width: 0, height: 0 }
  const insets = contentInsets(style)
  return { width: insets.left + insets.right, height: insets.top + insets.bottom }
}

/**
 * Explicit sizes count the padding and borders CSS places outside them, and a border-box size
 * smaller than its padding and borders grows to hold them, as its content box is at least empty.
 */
export function applyBoxSizing(node: SceneNode, style: DesignStyleDeclaration): void {
  const width = firstCSSNumber(style, 'width')
  const height = firstCSSNumber(style, 'height')
  // A size `aspect-ratio` derives from the other is a content size too.
  const ratio = parseCSSAspectRatio(pickStyle(style, 'aspect-ratio')) !== null
  const sizedAcross = width !== null || (ratio && height !== null)
  const sizedDown = height !== null || (ratio && width !== null)
  if (pickStyle(style, 'box-sizing')?.trim() === 'border-box') {
    const insets = contentInsets(style)
    if (sizedAcross) node.width = Math.max(node.width, insets.left + insets.right)
    if (sizedDown) node.height = Math.max(node.height, insets.top + insets.bottom)
    return
  }
  const extras = contentBoxExtras(style)
  if (extras.width > 0) {
    if (sizedAcross) node.width += extras.width
    if (node.minWidth !== null) node.minWidth += extras.width
    if (node.maxWidth !== null) node.maxWidth += extras.width
  }
  if (extras.height > 0) {
    if (sizedDown) node.height += extras.height
    if (node.minHeight !== null) node.minHeight += extras.height
    if (node.maxHeight !== null) node.maxHeight += extras.height
  }
}

/** A side's padding: its own, its axis's, or its value in the `padding` shorthand. */
function paddingOf(style: DesignStyleDeclaration, side: BorderSide, axis: 'block' | 'inline') {
  return (
    firstCSSNumber(style, `padding-${side}`, `padding-${axis}`) ??
    parseCSSNumber(sideValue(style, `padding-${side}`, 'padding', side)) ??
    0
  )
}

export function applyPadding(node: SceneNode, style: DesignStyleDeclaration): void {
  node.paddingTop = paddingOf(style, 'top', 'block')
  node.paddingRight = paddingOf(style, 'right', 'inline')
  node.paddingBottom = paddingOf(style, 'bottom', 'block')
  node.paddingLeft = paddingOf(style, 'left', 'inline')
}

/**
 * Draws the element's border as an inside stroke that takes room in layout, as a CSS border does,
 * and returns whether it drew one. A border without a style is not drawn and takes no room; one
 * transparent in every mode draws nothing and becomes the padding it takes; one a theme colors
 * in another mode is kept while it is transparent.
 */
export function applyBorder(
  node: SceneNode,
  element: DesignElement,
  style: DesignStyleDeclaration
): boolean {
  const bordered = drawsBorder(element, style)
  if (hasBorder(style) && !bordered) padForBorder(node, style)
  if (!bordered) return false
  const strokes = colorToStrokeFromCSS(
    firstStrokeColor(style),
    strokeWeightFromStyle(style)?.toString(),
    element.references !== undefined
  )
  if (strokes.length === 0) return true
  const dashPattern = dashPatternFromCSS(style, strokes[0].weight)
  if (dashPattern.length > 0) {
    strokes[0].dashPattern = dashPattern
    node.dashPattern = dashPattern
  }
  node.strokes = strokes
  setBorderWeights(node, style, strokes[0])
  node.strokesIncludedInLayout = true
  return true
}
