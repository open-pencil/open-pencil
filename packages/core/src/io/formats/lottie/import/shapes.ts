import { noop } from 'es-toolkit/function'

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
  | {
      kind: 'group'
      transform: Record<string, unknown>
      items: unknown[]
      name: string
      /** The transform of the still groups around it, in its container's space. */
      around: Mat3
      /** The opacity of the still groups around it. */
      opacity: number
      /** Paint items listed after it, which paint its paths too, top first. */
      inherited: Record<string, unknown>[]
    }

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
  private runItems: Record<string, unknown>[] = []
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
    // A paint paints every path above it, a moving group's too.
    for (const step of this.steps)
      if (step.kind === 'group') appendAll(step.inherited, this.runItems)
    this.run = []
    this.runItems = []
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
      this.steps.push({
        kind: 'group',
        transform,
        items,
        name: nameOf(item.nm, 'Group'),
        around: Matrix.multiply(
          Matrix.invert(spaceMatrix(this.container)) ?? Matrix.identity(),
          this.matrix
        ),
        opacity: this.opacity,
        inherited: []
      })
      return
    }
    if (transform && restOf(transform.sk, asNumber, 0) !== 0)
      this.ctx.warn(this.container.layerName, 'skew', 'Skew is left out.')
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
      // So does a stroke beside another when either's width changes, as Motion moves one width.
      const strokes = this.run.filter((other) => other.kind === 'stroke')
      if (
        paint.kind === 'stroke' &&
        (this.run.some((other) => other.kind === 'fill') ||
          (strokes.length > 0 && (paint.widthMoves || strokes.some((other) => other.widthMoves))))
      )
        this.finish()
      this.run.push(paint)
      this.runItems.push(item)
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

/** How far a matrix may be from doing nothing and still count as nothing. */
const STILL = 1e-9

/**
 * A frame placed, turned, scaled, and faded as the still groups around a moving one are, which
 * the moving group's own frame goes into; the container itself when they change nothing.
 */
function stillFrame(ctx: ImportContext, container: Container, around: Mat3, opacity: number) {
  const [a, b, tx, c, d, ty] = around
  const plain =
    Math.abs(a - 1) < STILL &&
    Math.abs(d - 1) < STILL &&
    Math.abs(b) < STILL &&
    Math.abs(c) < STILL &&
    Math.abs(tx) < STILL &&
    Math.abs(ty) < STILL
  if (plain && opacity === 1) return { container, centre: noop }
  const sx = Math.hypot(a, c)
  const sy = sx > 0 ? (a * d - b * c) / sx : 0
  const held = (k: unknown) => ({ a: 0, k })
  const transform = {
    a: held([0, 0]),
    p: held([tx, ty]),
    s: held([sx * 100, sy * 100]),
    r: held((Math.atan2(c, a) * 180) / Math.PI),
    o: held(opacity * 100)
  }
  const { host, inner, centre } = transformedFrame(ctx, container, transform, 'Group')
  return { container: { ...container, nodeId: host, space: inner }, centre }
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
    const outside = stillFrame(ctx, container, step.around, step.opacity)
    const { host, inner, centre } = transformedFrame(
      ctx,
      outside.container,
      step.transform,
      step.name
    )
    // The paints after the group paint its paths below what it paints itself.
    writeShapes(ctx, { ...outside.container, nodeId: host, space: inner }, [
      ...step.items,
      ...step.inherited
    ])
    centre()
    outside.centre()
  }
}
