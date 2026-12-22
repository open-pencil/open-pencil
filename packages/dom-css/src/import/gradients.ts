import valueParser, { type Node } from 'postcss-value-parser'

import type { Fill, GradientStop } from '@open-pencil/scene-graph'
import { tryParseColor } from '@open-pencil/scene-graph/color'
import { TRANSPARENT } from '@open-pencil/scene-graph/constants'
import { cssLayerNodes, dimension, parseCSSPosition } from '@open-pencil/scene-graph/css'
import {
  ellipticalGradientTransform,
  linearGradientTransform
} from '@open-pencil/scene-graph/gradient'
import { solidPaintColor } from '@open-pencil/scene-graph/paints'
import type { Vector } from '@open-pencil/scene-graph/primitives'

/**
 * CSS gradients as gradient fills. A CSS gradient is laid out in the box it paints, so each is
 * read for a box of a given size: a linear one's line runs through the box's centre and ends
 * where its corners meet it, a radial one's size keywords measure to the box's sides and
 * corners, and a conic one turns about a point of the box.
 */

interface Box {
  width: number
  height: number
}

/** A color stop as written: its color and where it is, as a share of the gradient's length. */
interface WrittenStop {
  color: GradientStop['color']
  position: number | null
}

const ANGLE_UNITS: ReadonlyMap<string, number> = new Map([
  ['deg', 1],
  ['grad', 0.9],
  ['rad', 180 / Math.PI],
  ['turn', 360]
])

/** A CSS angle in degrees, or null for anything else; a bare `0` is an angle too. */
function angleDegrees(node: Node | undefined): number | null {
  if (node?.type !== 'word') return null
  const parsed = dimension(node.value)
  if (!parsed) return null
  if (parsed.unit === '') return parsed.number === 0 ? 0 : null
  const scale = ANGLE_UNITS.get(parsed.unit)
  return scale === undefined ? null : parsed.number * scale
}

/**
 * A length or percentage as a share of `length` pixels, or null: `50%` and, where the length is
 * known, `40px`.
 */
function share(node: Node | undefined, length: number): number | null {
  if (node?.type !== 'word') return null
  const parsed = dimension(node.value)
  if (!parsed) return null
  if (parsed.unit === '%') return parsed.number / 100
  if (parsed.unit === 'px' || (parsed.unit === '' && parsed.number === 0)) {
    return length > 0 ? parsed.number / length : null
  }
  return null
}

const isWord = (node: Node | undefined, value: string) =>
  node?.type === 'word' && node.value.toLowerCase() === value

/**
 * The parts before a gradient's stops without the color space it blends in, which the canvas
 * does not follow: `in oklab`, or `in oklch longer hue`, before or after what shapes it.
 */
function withoutInterpolation(nodes: readonly Node[]): Node[] {
  const at = nodes.findIndex((node) => isWord(node, 'in'))
  if (at === -1) return [...nodes]
  // `in`, the color space, and with a hue's direction its two words.
  const length = isWord(nodes.at(at + 3), 'hue') ? 4 : 2
  return [...nodes.slice(0, at), ...nodes.slice(at + length)]
}

/**
 * The stops a gradient's layers after its first write, each placed with `place`, or null when a
 * layer is no stop. A stop with two positions is two stops of its color, and a hint between two
 * stops, which only moves their midpoint, is left out.
 */
function writtenStops(
  layers: readonly Node[][],
  place: (node: Node) => number | null
): WrittenStop[] | null {
  const stops: WrittenStop[] = []
  for (const layer of layers) {
    const first = layer.at(0)
    const positions = layer.slice(1)
    if (!first) return null
    const color = tryParseColor(valueParser.stringify(first))
    if (!color) {
      // A hint: a position alone.
      if (layer.length === 1 && place(first) !== null) continue
      return null
    }
    if (positions.length > 2) return null
    const placed = positions.map(place)
    if (placed.some((position) => position === null)) return null
    if (placed.length === 0) stops.push({ color, position: null })
    for (const position of placed) stops.push({ color, position })
  }
  return stops.length > 0 ? stops : null
}

/**
 * Where each stop is as CSS resolves it: the first without a position at the start and the last
 * at the end, none before the one ahead of it, and those in between spread evenly.
 */
function resolvedPositions(stops: readonly WrittenStop[]): number[] {
  const positions = stops.map((stop) => stop.position)
  if (positions[0] === null) positions[0] = 0
  if (positions.at(-1) === null) positions[positions.length - 1] = 1
  let reached = Number.NEGATIVE_INFINITY
  for (const [index, position] of positions.entries()) {
    if (position === null) continue
    reached = Math.max(reached, position)
    positions[index] = reached
  }
  let from = 0
  for (let index = 1; index < positions.length; index++) {
    const position = positions[index]
    if (position === null) continue
    const start = positions[from] ?? 0
    for (let between = from + 1; between < index; between++) {
      positions[between] = start + ((position - start) * (between - from)) / (index - from)
    }
    from = index
  }
  return positions.map((position) => position ?? 0)
}

/**
 * The color at `at` between two stops, by how far along it is from one to the other. Colors
 * blend with their alpha taken into them, as CSS blends a gradient's, so a color fading to
 * transparent keeps its hue.
 */
function colorBetween(from: GradientStop, to: GradientStop, at: number): GradientStop['color'] {
  const span = to.position - from.position
  const share = span > 0 ? (at - from.position) / span : 0
  const mix = (a: number, b: number) => a + (b - a) * share
  const alpha = mix(from.color.a, to.color.a)
  const channel = (key: 'r' | 'g' | 'b') =>
    alpha > 0 ? mix(from.color[key] * from.color.a, to.color[key] * to.color.a) / alpha : 0
  return { r: channel('r'), g: channel('g'), b: channel('b'), a: alpha }
}

/**
 * The stops from `from` to `to`: those before or past that span are left out, and the color the
 * gradient has where it is cut stands at the cut, so what is left looks as it did.
 */
function stopsWithin(stops: readonly GradientStop[], from: number, to: number): GradientStop[] {
  const within = stops.filter((stop) => stop.position >= from && stop.position <= to)
  const before = stops.findLast((stop) => stop.position < from)
  const after = stops.find((stop) => stop.position > to)
  const first = stops.find((stop) => stop.position >= from)
  const last = stops.findLast((stop) => stop.position <= to)
  const start = before && {
    position: from,
    color: first ? colorBetween(before, first, from) : before.color
  }
  const end = after && { position: to, color: last ? colorBetween(last, after, to) : after.color }
  return [...(start ? [start] : []), ...within, ...(end ? [end] : [])]
}

/**
 * The stops of a fill and the span of the gradient's length they cover: a fill's stops lie from
 * 0 to 1, so stops written before the start or past the end stretch the gradient to hold them,
 * where `stretch` allows it, and are otherwise cut off there.
 */
function fillStops(
  stops: readonly WrittenStop[],
  stretch: { before: boolean; after: boolean }
): { stops: GradientStop[]; from: number; to: number } {
  const positions = resolvedPositions(stops)
  const from = stretch.before ? Math.min(0, positions.at(0) ?? 0) : 0
  // Positions never fall, so the last is the farthest.
  const to = stretch.after ? Math.max(1, positions.at(-1) ?? 1) : 1
  const placed = stops.map((stop, index) => ({
    color: stop.color,
    position: positions.at(index) ?? 0
  }))
  return {
    from,
    to,
    stops: stopsWithin(placed, from, to).map((stop) => ({
      color: stop.color,
      position: (stop.position - from) / (to - from)
    }))
  }
}

function gradientFill(
  type: Fill['type'],
  gradientStops: GradientStop[],
  gradientTransform: Fill['gradientTransform']
): Fill {
  return {
    type,
    color: gradientStops.at(0)?.color ?? TRANSPARENT,
    opacity: 1,
    visible: true,
    gradientStops,
    gradientTransform
  }
}

const SIDES: Record<string, Vector> = {
  top: { x: 0, y: -1 },
  bottom: { x: 0, y: 1 },
  left: { x: -1, y: 0 },
  right: { x: 1, y: 0 }
}

/**
 * The angle a linear gradient's first layer gives it in `box`, 0 pointing up and 90 right, or
 * null when the layer is a stop: `45deg`, `to right`, or `to top left`, which points at that
 * corner so that the box's other diagonal is one color.
 */
function linearAngle(nodes: readonly Node[], box: Box): number | null {
  const [first, ...rest] = nodes
  if (nodes.length === 1) return angleDegrees(first)
  if (!isWord(first, 'to') || rest.length === 0 || rest.length > 2) return null
  const toward = { x: 0, y: 0 }
  for (const node of rest) {
    const side = node.type === 'word' ? SIDES[node.value.toLowerCase()] : undefined
    if (!side) return null
    toward.x += side.x
    toward.y += side.y
  }
  // A corner's line is square to the diagonal between the two other corners.
  const direction =
    rest.length === 2 ? { x: toward.x * box.height, y: toward.y * box.width } : toward
  return (Math.atan2(direction.x, -direction.y) * 180) / Math.PI
}

/**
 * A gradient's layers as what shapes it and its stops: the first layer shapes it unless it
 * starts with a color, and is then given without the color space it names.
 */
function gradientParts(layers: Node[][]): { shape: Node[]; stopLayers: Node[][] } | null {
  const head = layers.at(0)
  if (!head) return null
  const written = withoutInterpolation(head)
  const first = written.at(0)
  const shapes =
    written.length < head.length ||
    (first !== undefined && !tryParseColor(valueParser.stringify(first)))
  return shapes
    ? { shape: written, stopLayers: layers.slice(1) }
    : { shape: [], stopLayers: layers }
}

type GradientReader = (shape: Node[], stopLayers: Node[][], box: Box) => Fill | null

const linearGradient: GradientReader = (shape, stopLayers, box) => {
  // Without a direction the gradient runs down.
  const angle = shape.length === 0 ? 180 : linearAngle(shape, box)
  if (angle === null) return null
  const radians = (angle * Math.PI) / 180
  const direction = { x: Math.sin(radians), y: -Math.cos(radians) }
  const length = Math.abs(box.width * direction.x) + Math.abs(box.height * direction.y)
  const stops = writtenStops(stopLayers, (node) => share(node, length))
  if (!stops || length <= 0) return null
  const { stops: gradientStops, from, to } = fillStops(stops, { before: true, after: true })
  // The line's ends in the layer's unit square, moved out to where the first and last stop are.
  const point = (along: number): Vector => ({
    x: 0.5 + ((along - 0.5) * length * direction.x) / box.width,
    y: 0.5 + ((along - 0.5) * length * direction.y) / box.height
  })
  return gradientFill(
    'GRADIENT_LINEAR',
    gradientStops,
    linearGradientTransform(point(from), point(to), box.width, box.height)
  )
}

/** A position in the layer's unit square, as `at` takes it. */
function position(nodes: readonly Node[], box: Box): Vector | null {
  const at = parseCSSPosition(
    nodes.map((node) => valueParser.stringify(node)),
    box
  )
  return at && { x: at.x / box.width, y: at.y / box.height }
}

/** What follows `at` among a gradient's first layer, with what came before it. */
function splitAt(nodes: readonly Node[]): { before: Node[]; at: Node[] | null } {
  const index = nodes.findIndex((node) => isWord(node, 'at'))
  if (index === -1) return { before: [...nodes], at: null }
  return { before: nodes.slice(0, index), at: nodes.slice(index + 1) }
}

const RADIAL_SIZES = new Set(['closest-side', 'farthest-side', 'closest-corner', 'farthest-corner'])

/** The radii, in pixels, a size keyword gives a circle or an ellipse about a point of `box`. */
function keywordRadii(keyword: string, circle: boolean, center: Vector, box: Box): Vector {
  const cx = center.x * box.width
  const cy = center.y * box.height
  const pick = keyword.startsWith('closest') ? Math.min : Math.max
  const side = {
    x: pick(Math.abs(cx), Math.abs(box.width - cx)),
    y: pick(Math.abs(cy), Math.abs(box.height - cy))
  }
  if (!circle) {
    // An ellipse through a corner keeps the proportions of the one that touches the sides.
    const scale = keyword.endsWith('side') ? 1 : Math.SQRT2
    return { x: side.x * scale, y: side.y * scale }
  }
  const radius = keyword.endsWith('side') ? pick(side.x, side.y) : Math.hypot(side.x, side.y)
  return { x: radius, y: radius }
}

/** The radii, in pixels, written lengths give: a circle's one length, or an ellipse's two. */
function writtenRadii(lengths: readonly Node[], circle: boolean | null, box: Box): Vector | null {
  const first = lengths.at(0)
  const second = lengths.at(1)
  if (lengths.length === 1 && circle !== false) {
    // A circle's radius is a length; a percentage has nothing to be a share of.
    const radius = first?.type === 'word' ? dimension(first.value) : null
    return radius?.unit === 'px' ? { x: radius.number, y: radius.number } : null
  }
  if (lengths.length !== 2 || circle === true) return null
  const x = share(first, box.width)
  const y = share(second, box.height)
  return x === null || y === null ? null : { x: x * box.width, y: y * box.height }
}

/**
 * The radii, in pixels, a radial gradient's shape and size give it about `center` in `box`: a
 * circle's one length, an ellipse's two, or a keyword that measures to the box's sides or corners.
 */
function radialRadii(nodes: readonly Node[], center: Vector, box: Box): Vector | null {
  let circle: boolean | null = null
  let keyword = 'farthest-corner'
  const lengths: Node[] = []
  for (const node of nodes) {
    const word = node.type === 'word' ? node.value.toLowerCase() : ''
    if (word === 'circle' || word === 'ellipse') circle = word === 'circle'
    else if (RADIAL_SIZES.has(word)) keyword = word
    else lengths.push(node)
  }
  if (lengths.length > 0) return writtenRadii(lengths, circle, box)
  return keywordRadii(keyword, circle === true, center, box)
}

const radialGradient: GradientReader = (shape, stopLayers, box) => {
  const { before, at } = splitAt(shape)
  const center = at ? position(at, box) : { x: 0.5, y: 0.5 }
  const radii = center && radialRadii(before, center, box)
  if (!center || !radii || radii.x < 0 || radii.y < 0) return null
  // A gradient with no size is all past its edge, where its last color is.
  const sized = radii.x > 0 && radii.y > 0
  const stops = writtenStops(stopLayers, (node) => share(node, sized ? radii.x : 1))
  if (!stops) return null
  const last = stops.at(-1)
  if (!sized) return last ? { type: 'SOLID', ...solidPaintColor(last.color), visible: true } : null
  // Stops past the edge widen the gradient; none lies before its centre.
  const { stops: gradientStops, to } = fillStops(stops, { before: false, after: true })
  return gradientFill(
    'GRADIENT_RADIAL',
    gradientStops,
    ellipticalGradientTransform(
      center,
      { x: center.x + (radii.x * to) / box.width, y: center.y },
      { x: center.x, y: center.y + (radii.y * to) / box.height }
    )
  )
}

/** Where a conic gradient's stop is, as a share of a turn: an angle or a percentage. */
function turnShare(node: Node): number | null {
  const parsed = node.type === 'word' ? dimension(node.value) : null
  if (parsed?.unit === '%') return parsed.number / 100
  const degrees = angleDegrees(node)
  return degrees === null ? null : degrees / 360
}

const conicGradient: GradientReader = (shape, stopLayers, box) => {
  const { before, at } = splitAt(shape)
  const turned = isWord(before[0], 'from') ? angleDegrees(before[1]) : null
  const from = before.length === 0 ? 0 : turned
  const center = at ? position(at, box) : { x: 0.5, y: 0.5 }
  if (from === null || before.length > 2 || !center) return null
  const stops = writtenStops(stopLayers, turnShare)
  if (!stops) return null
  const { stops: gradientStops } = fillStops(stops, { before: false, after: false })
  // A fill's turn starts along its first radius, which points where the CSS one starts: up,
  // turned by `from`. Both radii are as long on screen, so the turn is even in any box.
  const radians = (from * Math.PI) / 180
  const radius = Math.min(box.width, box.height) / 2
  return gradientFill(
    'GRADIENT_ANGULAR',
    gradientStops,
    ellipticalGradientTransform(
      center,
      {
        x: center.x + (radius * Math.sin(radians)) / box.width,
        y: center.y - (radius * Math.cos(radians)) / box.height
      },
      {
        x: center.x + (radius * Math.cos(radians)) / box.width,
        y: center.y + (radius * Math.sin(radians)) / box.height
      }
    )
  )
}

const GRADIENTS: ReadonlyMap<string, GradientReader> = new Map([
  ['linear-gradient', linearGradient],
  ['radial-gradient', radialGradient],
  ['conic-gradient', conicGradient]
])

/**
 * Whether one `background-image` layer is a gradient `gradientFillFromCSS` reads. How it is
 * written decides that and not the box it is read for: one of any size reads it or does not.
 */
export function isCSSGradient(layer: string): boolean {
  return gradientFillFromCSS(layer, 1, 1) !== null
}

/**
 * The fill a CSS gradient paints over a box of `width` by `height` pixels, as one
 * `background-image` layer writes it; null for anything else, a repeating gradient included,
 * and for a gradient written in a way this does not read.
 */
export function gradientFillFromCSS(layer: string, width: number, height: number): Fill | null {
  const nodes = valueParser(layer.trim()).nodes
  const node = nodes.at(0)
  if (node?.type !== 'function' || nodes.length > 1) return null
  const read = GRADIENTS.get(node.value.toLowerCase())
  if (!read || width <= 0 || height <= 0) return null
  const parts = gradientParts(cssLayerNodes(node.nodes))
  return parts && read(parts.shape, parts.stopLayers, { width, height })
}
