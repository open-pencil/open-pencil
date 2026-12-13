import { compact } from 'es-toolkit/array'

import type { Fill } from '@open-pencil/scene-graph'
import { parseColor } from '@open-pencil/scene-graph/color'
import { parseDataURL } from '@open-pencil/scene-graph/images'
import type { Keyframe, KeyframeTrack } from '@open-pencil/scene-graph/motion'
import { easingPreset } from '@open-pencil/scene-graph/variables'
import { appendAll, maxOf, minOf } from '@open-pencil/std/arrays'
import { isRecord } from '@open-pencil/std/records'

import { TRANSPARENT } from '#core/constants'

import {
  childrenBounds,
  IDENTITY_SPACE,
  shiftChildren,
  type Container,
  type ImportContext
} from './context'
import { asNumber, readProperty, restOf, nameOf, type Property } from './read'
import { writeShapes } from './shapes'
import { float, holdEnds, sampledTrack, valueAt } from './tracks'
import { opacityTrack, transformedFrame } from './transform'

type Layer = Record<string, unknown>

/** The frames a composition plays, from its in point up to its out point. */
interface Span {
  inPoint: number
  outPoint: number
}

const LAYER_KINDS: Record<number, string> = {
  0: 'precomposition',
  1: 'solid',
  2: 'image',
  3: 'null',
  4: 'shape',
  5: 'text'
}

/** A solid layer's colour, as `#rrggbb`; black when it has none. */
function solidColor(value: unknown): Fill['color'] {
  const hex = typeof value === 'string' ? /^#?([\da-f]{6})/i.exec(value)?.[1] : undefined
  return parseColor(`#${hex ?? '000000'}`)
}

/**
 * The opacity track of a layer that shows only between its in and out points, as Lottie does,
 * and fades as its opacity says while it shows: nothing before it comes in, then its opacity,
 * then nothing once it goes out. Null when it plays throughout and does not fade, which a layer's
 * own opacity covers.
 */
function opacityOverTime(container: Container, layer: Layer, span: Span): KeyframeTrack | null {
  const ks = isRecord(layer.ks) ? layer.ks : {}
  const fade = readProperty(ks.o)
  const inPoint = Math.max(asNumber(layer.ip) ?? span.inPoint, span.inPoint)
  const outPoint = Math.min(asNumber(layer.op) ?? span.outPoint, span.outPoint)
  const shown = inPoint <= span.inPoint && outPoint >= span.outPoint
  const fades = opacityTrack(ks.o, container)
  if (shown) return fades
  const hold = easingPreset('HOLD')
  // A layer gone before the composition starts never shows.
  if (outPoint <= inPoint)
    return {
      operation: 'SET',
      keyframes: [{ time: container.timeOf(span.inPoint), value: float(0), easing: hold }]
    }
  const at = (frame: number) => (fade ? valueAt(fade, frame, asNumber) : 100) / 100
  const keyframes: Keyframe[] = []
  if (inPoint > span.inPoint)
    keyframes.push({ time: container.timeOf(span.inPoint), value: float(0), easing: hold })
  // While it shows it fades as its opacity says: its keyframes inside, as they are, and the
  // stretches its in and out points cut, sampled, as no easing of a whole stretch draws a part.
  const shows = fade?.animated
    ? shownFade(container, fade, fades, at, inPoint, outPoint)
    : [{ time: container.timeOf(inPoint), value: float(at(inPoint)), easing: hold }]
  // It comes in all at once.
  const [first, ...rest] = shows
  keyframes.push({ ...first, easing: hold })
  appendAll(keyframes, rest)
  if (outPoint < span.outPoint)
    keyframes.push({
      time: container.timeOf(outPoint) + OUT_POINT_STEP,
      value: float(0),
      easing: hold
    })
  return { operation: 'SET', keyframes }
}

/**
 * A fade between `inPoint` and `outPoint`: the keyframes inside as Motion eases them, and the
 * stretches the two points cut short sampled, holds kept.
 */
function shownFade(
  container: Container,
  fade: Property,
  fades: KeyframeTrack | null,
  at: (frame: number) => number,
  inPoint: number,
  outPoint: number
): Keyframe[] {
  const inside = fade.animated
    ? fade.keys.filter((key) => key.frame > inPoint && key.frame < outPoint)
    : []
  const sampled = (start: number, end: number) =>
    sampledTrack({ start, end, rate: container.frameRate }, container.timeOf, at, holdEnds(fade))
      .keyframes
  const firstKey = inside.at(0)
  const lastKey = inside.at(-1)
  if (!firstKey || !lastKey) return sampled(inPoint, outPoint)
  // The keyframes after the first inside, up to the last, keep the easing they arrive with.
  const from = container.timeOf(firstKey.frame)
  const to = container.timeOf(lastKey.frame)
  const exact = (fades?.keyframes ?? []).filter((key) => key.time > from && key.time <= to)
  return [
    ...sampled(inPoint, firstKey.frame),
    ...exact,
    ...sampled(lastKey.frame, outPoint).slice(1)
  ]
}

/** How deep compositions nest inside each other before the import stops. */
const MAX_NESTING = 64

/** How soon after its out point, in seconds, a layer is gone: the next instant. */
const OUT_POINT_STEP = 1e-4

/** The box a `width` × `height` layer covers from its own origin, in the frame it is drawn in. */
function boxIn(container: Container, width: number, height: number) {
  const { origin, scale } = container.space
  return { x: origin.x, y: origin.y, width: width * scale.x, height: height * scale.y }
}

/** A solid layer: a rectangle of its colour. */
function writeSolid(ctx: ImportContext, container: Container, layer: Layer): void {
  ctx.graph.createNode('RECTANGLE', container.nodeId, {
    name: 'Solid',
    ...boxIn(container, asNumber(layer.sw) ?? 0, asNumber(layer.sh) ?? 0),
    fills: [{ type: 'SOLID', color: solidColor(layer.sc), opacity: 1, visible: true }]
  })
}

/** An image layer: a rectangle the picture's size that shows it. */
function writeImage(ctx: ImportContext, container: Container, layer: Layer): void {
  const asset = typeof layer.refId === 'string' ? ctx.assets.get(layer.refId) : undefined
  const picture = isRecord(asset) && typeof asset.p === 'string' ? parseDataURL(asset.p) : null
  if (!isRecord(asset) || !picture) {
    ctx.warn(container.layerName, 'missing-image', 'A picture the file does not hold is left out.')
    return
  }
  ctx.graph.createNode('RECTANGLE', container.nodeId, {
    name: 'Image',
    ...boxIn(container, asNumber(asset.w) ?? 0, asNumber(asset.h) ?? 0),
    fills: [
      {
        type: 'IMAGE',
        imageHash: ctx.storeImage(picture.bytes),
        imageScaleMode: 'FILL',
        color: TRANSPARENT,
        opacity: 1,
        visible: true
      }
    ]
  })
}

/**
 * A precomposition layer: a frame that shows what falls in its box, its own layers on its own
 * clock, which starts when the layer does and runs at the layer's pace.
 */
function writePrecomposition(
  ctx: ImportContext,
  container: Container,
  layer: Layer,
  span: Span
): void {
  const id = typeof layer.refId === 'string' ? layer.refId : undefined
  const asset = id === undefined ? undefined : ctx.assets.get(id)
  const layers = isRecord(asset) && Array.isArray(asset.layers) ? asset.layers : null
  if (!id || !layers) return
  // A composition inside itself would never end, and one nested past any file's need is taken
  // for one.
  if (container.compositions.includes(id) || container.compositions.length >= MAX_NESTING) {
    ctx.warn(container.layerName, 'layer-kind', 'A composition that contains itself is left out.')
    return
  }
  if (layer.tm !== undefined)
    ctx.warn(
      container.layerName,
      'time-remap',
      'Time remapping is left out; the composition plays at its own pace.'
    )
  const clip = ctx.graph.createNode('FRAME', container.nodeId, {
    name: nameOf(layer.nm, 'Composition'),
    ...boxIn(container, asNumber(layer.w) ?? 0, asNumber(layer.h) ?? 0),
    fills: [],
    clipsContent: true
  })
  const start = asNumber(layer.st) ?? 0
  const stretch = asNumber(layer.sr) ?? 1
  writeLayers(
    ctx,
    {
      nodeId: clip.id,
      space: { origin: { x: 0, y: 0 }, scale: container.space.scale },
      timeOf: (frame) => container.timeOf(frame * stretch + start),
      frameRate: container.frameRate,
      layerName: container.layerName,
      compositions: [...container.compositions, id]
    },
    layers,
    { inPoint: (span.inPoint - start) / stretch, outPoint: (span.outPoint - start) / stretch }
  )
}

/** What a layer draws of its own, written into its frame in the layer's own space. */
function writeContent(ctx: ImportContext, container: Container, layer: Layer, span: Span): void {
  const kind = asNumber(layer.ty)
  if (kind === 4) writeShapes(ctx, container, Array.isArray(layer.shapes) ? layer.shapes : [])
  else if (kind === 1) writeSolid(ctx, container, layer)
  else if (kind === 2) writeImage(ctx, container, layer)
  else if (kind === 0) writePrecomposition(ctx, container, layer, span)
  else if (kind === 5) ctx.warn(container.layerName, 'text', 'Text layers are left out.')
  else if (kind !== 3)
    ctx.warn(
      container.layerName,
      'layer-kind',
      `A ${LAYER_KINDS[kind ?? -1] ?? 'kind of'} layer is left out.`
    )
}

/** Reports what a layer has that the import leaves out. */
function warnLeftOut(ctx: ImportContext, name: string, layer: Layer): void {
  if (layer.hasMask === true || Array.isArray(layer.masksProperties))
    ctx.warn(name, 'mask', 'Masks are left out.')
  if (asNumber(layer.tt)) ctx.warn(name, 'matte', 'Track mattes are left out.')
  if (Array.isArray(layer.ef) && layer.ef.length > 0)
    ctx.warn(name, 'effect', 'Layer effects are left out.')
}

/**
 * Where a layer's content goes, its opacity and in and out points on it: a frame of its own in
 * `holder` for a layer others follow, as Lottie passes on a transform but not opacity, or else
 * the layer's frame, which then fades.
 */
function contentFrame(
  ctx: ImportContext,
  container: Container,
  layer: Layer,
  span: Span,
  {
    frame,
    holder,
    followed,
    hidden
  }: { frame: string; holder: string; followed: boolean; hidden: boolean }
): string {
  const ks = isRecord(layer.ks) ? layer.ks : {}
  const fades = opacityOverTime(container, layer, span)
  if (followed)
    return ctx.graph.createNode('FRAME', holder, {
      name: 'Content',
      width: 0,
      height: 0,
      fills: [],
      clipsContent: false,
      opacity: startOpacity(fades) ?? restOf(ks.o, asNumber, 100) / 100,
      visible: !hidden,
      ...(fades && { keyframeTracks: { opacity: fades } })
    }).id
  if (fades) {
    const current = ctx.graph.getNode(frame)?.keyframeTracks ?? {}
    ctx.graph.updateNode(frame, {
      opacity: startOpacity(fades) ?? 1,
      keyframeTracks: { ...current, opacity: fades }
    })
  }
  return holder
}

/**
 * The opacity a layer's track gives it as the timeline starts, which the layer keeps as its own:
 * a layer that comes in later is hidden until then, so the layers drawn still, as on a canvas
 * that is not playing or in Figma, look as the animation's first frame does.
 */
function startOpacity(fades: KeyframeTrack | null): number | undefined {
  const first = fades?.keyframes[0]?.value
  return first?.type === 'FLOAT' ? first.value : undefined
}

/** Sizes a frame of a layer's content to what it holds, keeping where everything is drawn. */
function fitToContent(ctx: ImportContext, frameId: string): void {
  const bounds = childrenBounds(ctx.graph, frameId)
  const frame = ctx.graph.getNode(frameId)
  if (!bounds || !frame) return
  shiftChildren(ctx.graph, frameId, { x: -bounds.minX, y: -bounds.minY })
  ctx.graph.updateNode(frameId, {
    x: frame.x + bounds.minX,
    y: frame.y + bounds.minY,
    width: bounds.maxX - bounds.minX,
    height: bounds.maxY - bounds.minY
  })
}

/** Stacks the frames in `holder` as their layers are listed, the first on top. */
function stackByPlace(ctx: ImportContext, holder: string, placeOf: ReadonlyMap<string, number>) {
  const placed = (id: string) => placeOf.get(id) ?? Number.MAX_SAFE_INTEGER
  const ordered = ctx.graph.getChildren(holder).toSorted((a, b) => placed(b.id) - placed(a.id))
  for (const [index, child] of ordered.entries()) ctx.graph.insertChildAt(child.id, holder, index)
}

/**
 * Writes a composition's layers into `container`, each a frame that moves as it does, stacked as
 * Lottie stacks them, the first on top. A layer parented to another is nested in its frame, so it
 * follows the other's transform; matte sources draw only through what they matte, which is not
 * imported yet, so they are left out.
 */
export function writeLayers(
  ctx: ImportContext,
  container: Container,
  layers: readonly unknown[],
  span: Span
): void {
  const all = layers.filter((layer): layer is Layer => isRecord(layer))
  const byIndex = new Map(
    all.flatMap((layer) => (typeof layer.ind === 'number' ? [[layer.ind, layer]] : []))
  )
  const written = new Map<Layer, { nodeId: string; space: Container['space'] }>()
  const linkOf = (layer: Layer) =>
    typeof layer.parent === 'number' ? byIndex.get(layer.parent) : undefined
  // A layer whose parents lead back to it follows none of them: the file says nothing it can do.
  const looped = new Set(
    all.filter((layer) => {
      const seen = new Set<Layer>([layer])
      for (let at = linkOf(layer); at; at = linkOf(at)) {
        if (seen.has(at)) return true
        seen.add(at)
      }
      return false
    })
  )
  const parentOf = (layer: Layer) => (looped.has(layer) ? undefined : linkOf(layer))
  const parents = new Set(all.flatMap((layer): Layer[] => compact([parentOf(layer)])))
  // A layer and the layers that follow it, by their place in the list.
  const places = new Map(all.map((layer, place) => [layer, place]))
  const descends = (layer: Layer, ancestor: Layer): boolean => {
    const seen = new Set<Layer>()
    for (let at = parentOf(layer); at && !seen.has(at); at = parentOf(at)) {
      if (at === ancestor) return true
      seen.add(at)
    }
    return false
  }
  /**
   * Whether the layers that follow `parent` sit next to it in the list, nothing else between
   * them: then they nest in its frame and stack as Lottie stacks them. Otherwise each draws at its
   * own place, under a frame of its own that moves as the parent does.
   */
  const nests = (parent: Layer): boolean => {
    const family = all.filter((layer) => layer === parent || descends(layer, parent))
    const placed = family.map((layer) => places.get(layer) ?? 0)
    return maxOf(placed) - minOf(placed) + 1 === family.length
  }
  const nesting = new Map([...parents].map((parent) => [parent, nests(parent)]))
  type Host = { nodeId: string; space: Container['space'] }
  // Where each layer's frame, and a followed layer's content, comes in the list.
  const placeOf = new Map<string, number>()
  /** Where a layer's frame goes: in its parent's frame, or in a frame that follows the parent. */
  // A frame that follows a parent stands where the layer it holds is listed.
  const hostOf = (layer: Layer, place = places.get(layer) ?? 0): Host | null => {
    const parent = parentOf(layer)
    if (!parent) return { nodeId: container.nodeId, space: container.space }
    if (nesting.get(parent)) return write(parent)
    const above = hostOf(parent, place)
    if (!above) return null
    const name = nameOf(parent.nm, 'Layer')
    const { frame, host, inner, centre } = transformedFrame(
      ctx,
      { ...container, nodeId: above.nodeId, space: above.space, layerName: name },
      parent.ks,
      name,
      {},
      { opacity: false }
    )
    placeOf.set(frame.id, place)
    centre()
    return { nodeId: host, space: inner }
  }
  const write = (layer: Layer): Host | null => {
    const known = written.get(layer)
    if (known) return known
    const host = hostOf(layer)
    if (!host) return null
    const name = nameOf(layer.nm, LAYER_KINDS[asNumber(layer.ty) ?? -1] ?? 'Layer')
    const at: Container = { ...container, nodeId: host.nodeId, space: host.space, layerName: name }
    warnLeftOut(ctx, name, layer)
    // Lottie parents pass on their transform but not their opacity or in and out points, so a
    // layer others follow keeps those on a frame of its content, beside the layers that follow it.
    const followed = parents.has(layer) && nesting.get(layer) === true
    const hidden = layer.hd === true || asNumber(layer.td) === 1
    const {
      frame,
      host: holder,
      inner,
      centre
    } = transformedFrame(
      ctx,
      at,
      layer.ks,
      name,
      { visible: followed || !hidden },
      { opacity: !followed }
    )
    const content = contentFrame(ctx, at, layer, span, {
      frame: frame.id,
      holder,
      followed,
      hidden
    })
    const entry = { nodeId: holder, space: inner }
    written.set(layer, entry)
    const place = places.get(layer) ?? 0
    placeOf.set(frame.id, place)
    if (followed) placeOf.set(content, place)
    writeContent(ctx, { ...at, nodeId: content, space: inner }, layer, span)
    if (followed) fitToContent(ctx, content)
    centre()
    return entry
  }
  // The first layer is on top: layers are written from the last, so each lands above the one before.
  for (const layer of all.toReversed()) write(layer)
  // A parent listed above the layers that follow it was written first, under them: each frame
  // that holds a family goes back to the order the list gives.
  for (const [parent, nested] of nesting) {
    const holder = nested ? written.get(parent)?.nodeId : undefined
    if (holder) stackByPlace(ctx, holder, placeOf)
  }
}

export { IDENTITY_SPACE }
