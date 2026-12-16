import { clipPolygon } from '@open-pencil/scene-graph/clipping'
import {
  colorToSRGBHex,
  compositeOver,
  contrastRatio,
  convertColor
} from '@open-pencil/scene-graph/color'
import { BLACK } from '@open-pencil/scene-graph/constants'
import { getNodeLocalMatrix } from '@open-pencil/scene-graph/coordinate'
import Matrix, { type Mat3 } from '@open-pencil/scene-graph/matrix'
import { isVisibleNonZeroPaint } from '@open-pencil/scene-graph/paints'
import type { Color, Vector } from '@open-pencil/scene-graph/primitives'

import { defineRule } from '#core/lint/rule'
import type { LintNode, RuleContext } from '#core/lint/types'

/** WCAG AA: 4.5:1 for text, 3:1 for large text, which is 24px, or 18.66px when bold. */
const MIN_CONTRAST = 4.5
const MIN_LARGE_CONTRAST = 3
const LARGE_TEXT_PX = 24
const LARGE_BOLD_TEXT_PX = 18.66
const BOLD_WEIGHT = 700

function minContrast(style: { fontSize: number; fontWeight: number }): number {
  const large =
    style.fontSize >= LARGE_TEXT_PX ||
    (style.fontSize >= LARGE_BOLD_TEXT_PX && style.fontWeight >= BOLD_WEIGHT)
  return large ? MIN_LARGE_CONTRAST : MIN_CONTRAST
}

/** The strictest threshold any stretch of the text needs. */
function requiredContrast(node: {
  fontSize: number
  textStyles?: { fontSize: number; fontWeight: number }[]
}): number {
  const styles = node.textStyles ?? [{ fontSize: node.fontSize, fontWeight: 0 }]
  // A loop, not `Math.max(...)`: a text with a run per character can exceed the argument limit.
  let required = 0
  for (const style of styles) required = Math.max(required, minContrast(style))
  return required
}

type SolidPaint = LintNode['fills'][number] & {
  color: NonNullable<LintNode['fills'][number]['color']>
}

function isSolidPaint(fill: LintNode['fills'][number]): fill is SolidPaint {
  return fill.type === 'SOLID' && fill.visible && fill.color != null
}

function opaque(color: Pick<Color, 'r' | 'g' | 'b'>): Color {
  return { ...color, a: 1 }
}

/** Layers whose box is painted edge to edge, so their fills cover whatever their box covers. */
const BOX_TYPES = new Set(['FRAME', 'RECTANGLE', 'COMPONENT', 'COMPONENT_SET', 'INSTANCE'])

/** A layer's own space mapped into its parent's; a flip leaves its box where it is. */
function layerMatrix(node: LintNode): Mat3 {
  return getNodeLocalMatrix({ ...node, type: 'FRAME', flipX: false, flipY: false })
}

/** The corners of a layer's box in its parent's space. */
function boxCorners(node: LintNode): Vector[] {
  const { width, height } = node
  return toParentSpace(
    [
      { x: 0, y: 0 },
      { x: width, y: 0 },
      { x: width, y: height },
      { x: 0, y: height }
    ],
    node
  )
}

/** `points` in `container`'s space, moved to its parent's space. */
function toParentSpace(points: Vector[], container: LintNode): Vector[] {
  const matrix = layerMatrix(container)
  return points.map((point) => Matrix.mapPoint(matrix, point))
}

function area(polygon: Vector[]): number {
  let twice = 0
  for (const [index, point] of polygon.entries()) {
    const next = polygon[(index + 1) % polygon.length]
    twice += point.x * next.y - next.x * point.y
  }
  return Math.abs(twice) / 2
}

/** How much of the text's quad `layer` covers: none, all of it, or part. */
function coverage(text: Vector[], layer: LintNode): 'none' | 'all' | 'part' {
  const covered = area(clipPolygon(text, boxCorners(layer)) ?? [])
  if (covered <= 0) return 'none'
  return covered >= area(text) - 1e-6 ? 'all' : 'part'
}

interface Coat {
  color: Color
  /** How much of what lies under it the coat hides: 1 for opaque. */
  alpha: number
}

/**
 * A layer's fills composited over nothing, in paint order, as the renderer draws them before
 * applying the layer's opacity; null when a gradient or image shows, since those are not
 * composited yet.
 */
function flatten(paints: LintNode['fills']): Coat | null {
  let coat: Coat = { color: { ...BLACK }, alpha: 0 }
  let unresolved = false
  for (const paint of paints) {
    if (!paint.visible || paint.opacity <= 0) continue
    if (!isSolidPaint(paint)) {
      unresolved ||= paint.type !== 'SOLID'
      continue
    }
    if (paint.opacity >= 1) {
      coat = { color: opaque(paint.color), alpha: 1 }
      unresolved = false
      continue
    }
    // Over a partly covered coat the paint's share of the result is its opacity over the total.
    const alpha = paint.opacity + coat.alpha * (1 - paint.opacity)
    coat = { color: compositeOver(opaque(paint.color), coat.color, paint.opacity / alpha), alpha }
  }
  return unresolved ? null : coat
}

/**
 * Puts a layer's fills, at the layer's `opacity`, under the translucent `coats` collected so
 * far: the backdrop once that completes it with something opaque, `null` when a gradient or
 * image shows, and `undefined` while everything collected is translucent.
 */
function coatUnder(
  coats: Coat[],
  paints: LintNode['fills'],
  opacity: number
): Color | null | undefined {
  const coat = flatten(paints)
  if (!coat) return null
  const alpha = coat.alpha * opacity
  if (alpha <= 0) return undefined
  if (alpha < 1) {
    coats.push({ color: coat.color, alpha })
    return undefined
  }
  return coats.reduceRight((bg, layer) => compositeOver(layer.color, bg, layer.alpha), coat.color)
}

interface SiblingBackdrops {
  layers: LintNode[]
  /** Number of candidate layers painted before each child. */
  before: Map<string, number>
}

const NO_SIBLING_BACKDROPS: SiblingBackdrops = { layers: [], before: new Map() }

// The linter creates a rule context per run and drops it when the run ends.
const siblingBackdrops = new WeakMap<RuleContext, Map<LintNode, SiblingBackdrops>>()

function backdropsIn(parent: LintNode, context: RuleContext): SiblingBackdrops {
  if (parent.childIds.length < 2) return NO_SIBLING_BACKDROPS
  let indexes = siblingBackdrops.get(context)
  if (!indexes) {
    indexes = new Map()
    siblingBackdrops.set(context, indexes)
  }
  const cached = indexes.get(parent)
  if (cached) return cached

  const layers: LintNode[] = []
  const before = new Map<string, number>()
  for (const child of context.getChildren(parent)) {
    if (!before.has(child.id)) before.set(child.id, layers.length)
    if (!child.visible || child.opacity <= 0 || child.type === 'TEXT') continue
    const paints = child.fills.some(isVisibleNonZeroPaint)
    if (paints || child.childIds.length > 0) layers.push(child)
  }
  const backdrops = { layers, before }
  indexes.set(parent, backdrops)
  return backdrops
}

/**
 * What the text sits on, in paint order: at each ancestor, the layers painted before the
 * branch holding the text, topmost first, then the ancestor's own fills. Translucent solid
 * fills are composited over the nearest opaque one. Undefined when nothing opaque is under the
 * text, since what shows through a translucent fill then is not part of the design; when a
 * gradient or image shows above it; and when a layer under the text covers only part of it or
 * is not a box, since the text then has more than one background.
 */
function backdrop(node: LintNode, context: RuleContext): Color | undefined {
  const coats: Coat[] = []
  let text = boxCorners(node)
  let branch = node
  for (let parent = context.getParent(node); parent; parent = context.getParent(parent)) {
    const { layers, before } = backdropsIn(parent, context)
    for (let index = (before.get(branch.id) ?? 0) - 1; index >= 0; index--) {
      const layer = layers[index]
      const covers = coverage(text, layer)
      if (covers === 'none') continue
      if (covers === 'part' || !BOX_TYPES.has(layer.type) || layer.childIds.length > 0)
        return undefined
      const result = coatUnder(coats, layer.fills, layer.opacity)
      if (result !== undefined) return result ?? undefined
    }
    const result = coatUnder(coats, parent.fills, 1)
    if (result !== undefined) return result ?? undefined
    text = toParentSpace(text, parent)
    branch = parent
  }
  return undefined
}

export default defineRule({
  meta: {
    id: 'color-contrast',
    category: 'accessibility',
    severity: 'error',
    description: 'Text must have sufficient contrast against its background'
  },
  match: ['TEXT'],
  check(node, context) {
    // Paints under the topmost opaque solid fill are covered by it.
    const base = node.fills.findLastIndex((paint) => isSolidPaint(paint) && paint.opacity >= 1)
    const visible = node.fills.slice(Math.max(base, 0))
    // Gradients and images are not composited yet, so a stack showing one has no single color.
    if (visible.some((paint) => paint.type !== 'SOLID' && isVisibleNonZeroPaint(paint))) {
      return
    }
    const text = visible.filter(isSolidPaint)
    if (!text.some((paint) => paint.opacity > 0)) return
    const bg = backdrop(node, context)
    if (!bg) return
    const fg = text.reduce(
      (color, paint) => compositeOver(opaque(paint.color), color, paint.opacity),
      bg
    )
    // Composited in the document's profile, as the canvas blends; WCAG measures in sRGB, whose
    // formulas hold for components past 0 and 1, so a P3 color is measured as itself.
    const profile = context.colorProfile
    const ratio = contrastRatio(
      convertColor(fg, profile, 'srgb'),
      convertColor(bg, profile, 'srgb')
    )
    const minRatio = requiredContrast(node)
    if (ratio < minRatio)
      context.report({
        node,
        message: `Contrast ratio ${ratio.toFixed(2)}:1 is below WCAG AA`,
        suggest: 'Increase contrast between text and background',
        data: {
          ratio: Math.floor(ratio * 100) / 100,
          minRatio,
          foreground: colorToSRGBHex(fg, profile),
          background: colorToSRGBHex(bg, profile)
        }
      })
  }
})
