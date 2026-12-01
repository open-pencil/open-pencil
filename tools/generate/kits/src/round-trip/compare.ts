/**
 * How a variant drawn from generated code compares with the one the kit drew, layer by layer,
 * and what the generated code does by hand that its source left to layout or its tokens.
 */
import { compact } from 'es-toolkit'

import type { Fill, SceneGraph, SceneNode } from '@open-pencil/scene-graph'
import type { Rect } from '@open-pencil/scene-graph/primitives'

/** How far a layer may land from where the kit drew it, in pixels. */
const TOLERANCE = 1

/** A layer as the comparison sees it: where it shows in its variant, its color, and its text. */
interface Seen extends Rect {
  color: string | null
  /** Its opacity with its ancestors' in the variant, as it draws. */
  opacity: number
  text: string | null
}

/**
 * The first visible solid fill's color, as hex with the opacity it draws at, as the renderer
 * draws it: a shape at its fill's opacity whatever alpha the color keeps, text at the color's
 * alpha times that opacity. A transparent one is none.
 */
function colorOf(node: SceneNode): string | null {
  const alpha = (fill: Fill) => (node.type === 'TEXT' ? fill.color.a : 1) * fill.opacity
  const fill = node.fills.find((each) => each.visible && each.type === 'SOLID' && alpha(each) > 0)
  if (!fill || fill.type !== 'SOLID') return null
  const { r, g, b } = fill.color
  const channel = (value: number) =>
    Math.round(value * 255)
      .toString(16)
      .padStart(2, '0')
  return `#${channel(r)}${channel(g)}${channel(b)}@${Math.round(alpha(fill) * 100)}`
}

/** The part of a box a clip leaves showing, none where it shows nothing. */
function clipped(box: Rect, clip: Rect | null): Rect {
  if (!clip) return box
  const x = Math.max(box.x, clip.x)
  const y = Math.max(box.y, clip.y)
  const width = Math.max(0, Math.min(box.x + box.width, clip.x + clip.width) - x)
  const height = Math.max(0, Math.min(box.y + box.height, clip.y + clip.height) - y)
  return width > 0 && height > 0 ? { x, y, width, height } : { ...box, width: 0, height: 0 }
}

/**
 * The variant's visible layers in drawing order, each placed relative to the variant where the
 * layers that clip it leave it showing: a progress bar's indicator drawn full width and moved
 * out of its track shows as one as wide as its value. Text is where its words are.
 */
function seenLayers(graph: SceneGraph, root: SceneNode): Seen[] {
  const origin = graph.getAbsolutePosition(root.id)
  const seen: Seen[] = []
  const visit = (node: SceneNode, inherited: number, clip: Rect | null) => {
    if (!node.visible) return
    const opacity = inherited * node.opacity
    const at = graph.getAbsolutePosition(node.id)
    const own = { x: at.x - origin.x, y: at.y - origin.y, width: node.width, height: node.height }
    const shown = clipped(own, clip)
    // A box its clip leaves nothing of draws nothing, though what it holds may still show.
    const sized = own.width > 0 && own.height > 0
    const hidden = node.type !== 'TEXT' && sized && (shown.width === 0 || shown.height === 0)
    if (!hidden) {
      seen.push({
        // Text keeps its own box, as words moved under a clip show moved.
        ...(node.type === 'TEXT' ? own : shown),
        color: colorOf(node),
        opacity: Math.round(opacity * 100) / 100,
        text: node.type === 'TEXT' ? node.text : null
      })
    }
    const inner = node.clipsContent ? shown : clip
    for (const child of graph.getChildren(node.id)) visit(child, opacity, inner)
  }
  visit(root, 1, null)
  return seen
}

/** How a variant drawn from code differs from the kit's. */
export interface VariantDiff {
  /** Whether both have as many visible layers, which are then compared in order. */
  sameLayers: boolean
  /** The layers out of place, in another color or opacity, or with other text. */
  offLayers: number
  /** What differs on the first layer that does, as a reader would check it. */
  first: string | null
}

const near = (a: number, b: number) => Math.abs(a - b) <= TOLERANCE

/** What differs between a layer the kit drew and the one drawn from code, if anything. */
function differenceOf(index: number, a: Seen, b: Seen): string | null {
  const changes: string[] = []
  for (const key of ['x', 'y', 'width', 'height'] as const) {
    if (!near(a[key], b[key])) changes.push(`${key} ${round(a[key])} → ${round(b[key])}`)
  }
  if (a.color !== b.color) changes.push(`color ${a.color} → ${b.color}`)
  if (a.opacity !== b.opacity) changes.push(`opacity ${a.opacity} → ${b.opacity}`)
  if (a.text !== b.text) changes.push(`text ${JSON.stringify(a.text)} → ${JSON.stringify(b.text)}`)
  return changes.length > 0 ? `layer ${index}: ${changes.join(', ')}` : null
}

const round = (value: number) => Math.round(value * 10) / 10

export function compareVariant(
  graph: SceneGraph,
  original: SceneNode,
  drawnGraph: SceneGraph,
  drawn: SceneNode
): VariantDiff {
  const before = seenLayers(graph, original)
  const after = seenLayers(drawnGraph, drawn)
  const pairs = before.slice(0, after.length).map((layer, index) => [layer, after[index]] as const)
  const differences = compact(pairs.map(([a, b], index) => differenceOf(index, a, b)))
  return {
    sameLayers: before.length === after.length,
    offLayers: differences.length,
    first:
      differences[0] ??
      (before.length === after.length ? null : `${before.length} → ${after.length} layers`)
  }
}

/** What generated code writes out by hand where its source left it to layout or rounding. */
export interface CodeSmells {
  /** Widths in pixels, where the source sized to content or to its container. */
  fixedWidths: number
  /** Numbers written to six or more decimals, such as `25.999999046325684px`. */
  longFractions: number
}

export function codeSmells(code: string): CodeSmells {
  return {
    fixedWidths: code.match(/(?<![\w-])w-\[\d+(?:\.\d+)?px\]/g)?.length ?? 0,
    longFractions: code.match(/\d+\.\d{6,}/g)?.length ?? 0
  }
}
