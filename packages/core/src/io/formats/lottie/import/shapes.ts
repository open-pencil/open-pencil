import { computeAccurateBounds } from '@open-pencil/scene-graph/geometry'
import type { LottieLeftOut } from '@open-pencil/scene-graph/lottie'
import Matrix, { type Mat3 } from '@open-pencil/scene-graph/matrix'
import { type KeyframeTrack } from '@open-pencil/scene-graph/motion'
import { parseSVGPath } from '@open-pencil/scene-graph/parse-path'
import { transformVectorNetwork } from '@open-pencil/scene-graph/vector-network'
import { appendAll } from '@open-pencil/std/arrays'
import { isRecord } from '@open-pencil/std/records'

import { changingShape } from './boxes'
import type { Container, ImportContext } from './context'
import { itemContours, pathData, type Contour } from './geometry'
import { itemPaint, paintedLists, trimTracks, type Paint } from './paints'
import { asNumber, isAnimated, restOf, asPair, nameOf } from './read'
import { transformedFrame } from './transform'

/**
 * A vector layer in `container` drawing `contours` with `paints`, its fills under its strokes,
 * as a run of styles in a Lottie group paints them, trimmed as `trim` says.
 */
function paintedVector(
  ctx: ImportContext,
  container: Container,
  contours: Contour[],
  paints: Paint[],
  trim: Record<string, KeyframeTrack> | null,
  opacity: number
): void {
  if (contours.length === 0 || paints.length === 0) return
  const [only] = contours
  if (
    contours.length === 1 &&
    only.source &&
    !trim &&
    changingShape(ctx, container, only.source, paints, opacity)
  )
    return
  if (contours.some((contour) => contour.source))
    ctx.warn(
      container.layerName,
      'shape-morph',
      'A rectangle or ellipse that changes among other paths keeps its first size.'
    )
  const fills = paints.filter((paint) => paint.kind === 'fill')
  const network = parseSVGPath(pathData(contours), fills[0]?.winding ?? 'NONZERO', {
    includeOpenRegions: fills.length > 0
  })
  if (network.segments.length === 0) return
  const box = computeAccurateBounds(network)
  const painted = paintedLists(paints, box)
  ctx.graph.createNode('VECTOR', container.nodeId, {
    name: fills.length === 0 ? 'Stroke' : 'Fill',
    x: box.x,
    y: box.y,
    width: Math.max(box.width, 0.01),
    height: Math.max(box.height, 0.01),
    vectorNetwork: transformVectorNetwork([1, 0, -box.x, 0, 1, -box.y, 0, 0, 1], network),
    fills: painted.fills,
    strokes: painted.strokes,
    ...painted.line,
    opacity,
    keyframeTracks: { ...trim, ...painted.tracks }
  })
}

const UNSUPPORTED: Record<string, { feature: LottieLeftOut; label: string }> = {
  rp: { feature: 'repeater', label: 'repeater' },
  mm: { feature: 'merged-path', label: 'merged path' },
  rd: { feature: 'rounded-corners', label: 'rounded corners' },
  op: { feature: 'offset-path', label: 'offset path' },
  zz: { feature: 'zig-zag', label: 'zig zag' },
  tw: { feature: 'twist', label: 'twist' },
  pb: { feature: 'pucker-bloat', label: 'pucker and bloat' }
}

/** A group's own transform as a matrix, when it never changes. */
function groupMatrix(transform: Record<string, unknown>): Mat3 {
  const [px, py] = restOf(transform.p, asPair, [0, 0])
  const [ax, ay] = restOf(transform.a, asPair, [0, 0])
  const [sx, sy] = restOf(transform.s, asPair, [100, 100])
  const turn = (restOf(transform.r, asNumber, 0) * Math.PI) / 180
  return Matrix.multiply(
    Matrix.translated(px, py),
    Matrix.rotated(turn),
    Matrix.scaled(sx / 100, sy / 100),
    Matrix.translated(-ax, -ay)
  )
}

const changes = (transform: Record<string, unknown>) =>
  ['p', 'a', 's', 'r', 'o', 'sk'].some((key) => isAnimated(transform[key]))

/** A layer a group's plan makes: a vector of the paths above a run of paints, or a moving group. */
type Step =
  | {
      kind: 'vector'
      contours: Contour[]
      paints: Paint[]
      trim: Record<string, KeyframeTrack> | null
      opacity: number
    }
  | { kind: 'group'; transform: Record<string, unknown>; items: unknown[]; name: string }

/**
 * What a Lottie group draws, top first, and the contours it holds, for the paints of the groups
 * around it: each run of paints paints every path listed above it, nested groups' included, as
 * Lottie paints them. A group whose transform stays is folded into its paths; one whose transform
 * changes is a step of its own, a frame that moves.
 */
class GroupPlan {
  readonly steps: Step[] = []
  readonly contours: Contour[] = []
  private run: Paint[] = []
  private trim: Record<string, KeyframeTrack> | null = null

  constructor(
    private readonly ctx: ImportContext,
    private readonly container: Container,
    private readonly matrix: Mat3,
    private readonly opacity: number
  ) {}

  /** Ends the run of paints so far: a vector of the paths above it. */
  finish(): void {
    if (this.run.length > 0)
      this.steps.push({
        kind: 'vector',
        contours: [...this.contours],
        paints: this.run,
        trim: this.trim,
        opacity: this.opacity
      })
    this.run = []
  }

  /** A nested group: folded into its paths, or a moving step of its own. */
  group(item: Record<string, unknown>): void {
    const items: unknown[] = Array.isArray(item.it) ? item.it : []
    const transform = items.find(
      (inner): inner is Record<string, unknown> => isRecord(inner) && inner.ty === 'tr'
    )
    // Paints listed above a group paint only the paths above them.
    this.finish()
    if (transform && changes(transform)) {
      this.steps.push({ kind: 'group', transform, items, name: nameOf(item.nm, 'Group') })
      return
    }
    const groupOpacity = transform ? restOf(transform.o, asNumber, 100) / 100 : 1
    const inner = transform ? Matrix.multiply(this.matrix, groupMatrix(transform)) : this.matrix
    const nested = planGroup(this.ctx, this.container, items, inner, this.opacity * groupOpacity)
    appendAll(this.steps, nested.steps)
    appendAll(this.contours, nested.contours)
  }

  /**
   * A trim: it shortens every path above it, nested groups' too, so the paints of those paths
   * draw them shortened, and so do the paints below it.
   */
  trimWith(item: Record<string, unknown>): void {
    const { ctx, container } = this
    if (restOf(item.o, asNumber, 0) !== 0 || isAnimated(item.o))
      ctx.warn(container.layerName, 'trim-offset', 'A trim offset is left out.')
    this.finish()
    const shortened = trimTracks(container, item)
    if (!shortened) return
    this.trim = shortened
    for (const step of this.steps) {
      if (step.kind === 'group')
        ctx.warn(container.layerName, 'trim', 'A trim is not applied to a moving group above it.')
      else if (step.trim)
        ctx.warn(container.layerName, 'trim', 'Of two trims on one path, the first is kept.')
      else step.trim = shortened
    }
  }

  /** A paint, a path, or an item the import leaves out. */
  add(item: Record<string, unknown>): void {
    const { ctx, container } = this
    const paint = itemPaint(ctx, container, item, this.matrix)
    if (paint) {
      // A stroke under a fill paints below it, which one layer cannot: it starts a layer of its own.
      if (paint.kind === 'stroke' && this.run.some((other) => other.kind === 'fill')) this.finish()
      this.run.push(paint)
      return
    }
    const unsupported = typeof item.ty === 'string' ? UNSUPPORTED[item.ty] : undefined
    if (unsupported) {
      ctx.warn(container.layerName, unsupported.feature, `A ${unsupported.label} is left out.`)
      return
    }
    const drawn = itemContours(ctx, container.layerName, item, this.matrix)
    if (drawn.length === 0) return
    // Paints above a path do not paint it.
    this.finish()
    appendAll(this.contours, drawn)
  }
}

function planGroup(
  ctx: ImportContext,
  container: Container,
  items: readonly unknown[],
  matrix: Mat3,
  opacity: number
): { steps: Step[]; contours: Contour[] } {
  const plan = new GroupPlan(ctx, container, matrix, opacity)
  for (const item of items) {
    if (!isRecord(item) || item.hd === true || item.ty === 'tr') continue
    if (item.ty === 'gr') plan.group(item)
    else if (item.ty === 'tm') plan.trimWith(item)
    else plan.add(item)
  }
  plan.finish()
  return { steps: plan.steps, contours: plan.contours }
}

/** The matrix a container's space is, from a point of it to the layer it lands in. */
function spaceMatrix(container: Container): Mat3 {
  const { origin, scale } = container.space
  return [scale.x, 0, origin.x, 0, scale.y, origin.y, 0, 0, 1]
}

/**
 * Writes a Lottie layer's or group's shape items into `container` as vector layers, each
 * stacked as Lottie stacks it: the first item on top, so layers are made bottom first.
 */
export function writeShapes(
  ctx: ImportContext,
  container: Container,
  items: readonly unknown[]
): void {
  const { steps } = planGroup(ctx, container, items, spaceMatrix(container), 1)
  for (const step of steps.toReversed()) {
    if (step.kind === 'vector') {
      paintedVector(ctx, container, step.contours, step.paints, step.trim, step.opacity)
      continue
    }
    const { host, inner, centre } = transformedFrame(ctx, container, step.transform, step.name)
    writeShapes(ctx, { ...container, nodeId: host, space: inner }, step.items)
    centre()
  }
}
