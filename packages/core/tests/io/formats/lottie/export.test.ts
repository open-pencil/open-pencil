import { describe, expect, test } from 'bun:test'

import { dotLottiePixels, lottieSpecErrors } from '#core-tests/helpers/lottie'
import pixelmatch from 'pixelmatch'

import type { CanvasKit } from '@open-pencil/canvaskit'
import { SceneGraph, type Fill, type SceneNode } from '@open-pencil/scene-graph'
import { computeImageHash } from '@open-pencil/scene-graph/images'
import type { KeyframeTrack, KeyframeValue } from '@open-pencil/scene-graph/motion'
import { easingPreset } from '@open-pencil/scene-graph/variables'
import { expectDefined } from '@open-pencil/test-support/assert'

import { getCanvasKit } from '#core/canvaskit'
import { IORegistry, BUILTIN_IO_FORMATS } from '#core/io'
import { exportLottieDocument, renderNodeToLottie } from '#core/io/formats/lottie'
import type {
  LottieAnimation,
  LottieKeyframe,
  LottieLayer,
  LottieProperty,
  LottieValue
} from '#core/io/formats/lottie'
import { renderNodesToPixels, withHeadlessExport } from '#core/io/formats/raster'

const solid = (r: number, g: number, b: number, a = 1): Fill => ({
  type: 'SOLID',
  color: { r, g, b, a },
  opacity: 1,
  visible: true
})

const float = (value: number): KeyframeValue => ({ type: 'FLOAT', value })

function track(
  from: KeyframeValue,
  to: KeyframeValue,
  easing = easingPreset('LINEAR'),
  [start, end] = [0, 1]
): KeyframeTrack {
  return {
    operation: 'SET',
    keyframes: [
      { time: start, value: from, easing: easingPreset('LINEAR') },
      { time: end, value: to, easing }
    ]
  }
}

function newFrame(graph: SceneGraph, fields: Partial<SceneNode> = {}) {
  return graph.createNode('FRAME', graph.getPages()[0].id, {
    width: 120,
    height: 80,
    fills: [solid(1, 1, 1)],
    timeline: { duration: 1, autoplay: true, loop: false, muted: false },
    ...fields
  })
}

/** A layer's Lottie export, which must meet the Lottie 1.0 schema. */
async function lottieOf(graph: SceneGraph, nodeId: string) {
  const result = await withHeadlessExport(async (renderer) =>
    expectDefined(renderNodeToLottie(renderer, graph, nodeId))
  )
  expect(lottieSpecErrors(result.animation)).toEqual([])
  return result
}

/** Every layer of the animation, its compositions' included, depth first. */
function allLayers(animation: LottieAnimation): LottieLayer[] {
  const comps = new Map(
    animation.assets.flatMap((asset) => ('layers' in asset ? [[asset.id, asset.layers]] : []))
  )
  const visit = (layers: LottieLayer[]): LottieLayer[] =>
    layers.flatMap((layer) => [
      layer,
      ...(layer.ty === 0 ? visit(comps.get(layer.refId) ?? []) : [])
    ])
  return visit(animation.layers)
}

function layerNamed(animation: LottieAnimation, name: string): LottieLayer {
  return expectDefined(
    allLayers(animation).find((layer) => layer.nm === name),
    name
  )
}

function keyframes<T extends LottieValue>(property: LottieProperty<T>): LottieKeyframe<T>[] {
  if (property.a !== 1) throw new Error('Not animated')
  return property.k
}

/** How far a position moves from one keyframe to another. */
const moved = (from: LottieKeyframe<number[]>, to: LottieKeyframe<number[]>) =>
  to.s.map((value, index) => value - from.s[index])

describe('timing', () => {
  test('a keyframe pair becomes a keyframe pair that eases as the track does', async () => {
    const graph = new SceneGraph()
    const frame = newFrame(graph)
    const curve = { easing: 'CUSTOM_CUBIC' as const, bezier: { x1: 0.3, y1: 0.1, x2: 0.2, y2: 1 } }
    graph.createNode('RECTANGLE', frame.id, {
      name: 'Square',
      width: 10,
      height: 10,
      fills: [solid(0, 0, 0)],
      keyframeTracks: { 'motion/translationX': track(float(0), float(80), curve) }
    })
    const { animation, warnings } = await lottieOf(graph, frame.id)
    expect(warnings).toEqual([])
    // A timeline that plays once runs a frame longer, so players stop on its last moment.
    expect(animation).toMatchObject({ fr: 60, ip: 0, op: 61, w: 120, h: 80 })
    const [start, end, ...rest] = keyframes(layerNamed(animation, 'Square').ks.p)
    expect(rest).toEqual([])
    expect(start).toMatchObject({ t: 0, o: { x: 0.3, y: 0.1 }, i: { x: 0.2, y: 1 } })
    expect(end.t).toBe(60)
    expect(moved(start, end)).toEqual([80, 0])
  })

  test('fields eased differently in one stretch ease each dimension by its own curve', async () => {
    const graph = new SceneGraph()
    const frame = newFrame(graph)
    graph.createNode('RECTANGLE', frame.id, {
      name: 'Square',
      width: 10,
      height: 10,
      fills: [solid(0, 0, 0)],
      keyframeTracks: {
        'motion/translationX': track(float(0), float(80), easingPreset('EASE_IN')),
        'motion/translationY': track(float(0), float(40), easingPreset('OUT_CUBIC'))
      }
    })
    const { animation } = await lottieOf(graph, frame.id)
    const [first] = keyframes(layerNamed(animation, 'Square').ks.p)
    expect(first.o).toEqual({ x: [0.42, 0], y: [0, 0] })
    expect(first.i).toEqual({ x: [1, 0.58], y: [1, 1] })
  })

  test('a spring is sampled, keeping only the samples its curve needs', async () => {
    const graph = new SceneGraph()
    const frame = newFrame(graph)
    graph.createNode('RECTANGLE', frame.id, {
      name: 'Square',
      width: 10,
      height: 10,
      fills: [solid(0, 0, 0)],
      keyframeTracks: {
        'motion/translationX': track(float(0), float(80), easingPreset('SPRING_PRESET_ONE'))
      }
    })
    const { animation } = await lottieOf(graph, frame.id)
    const position = keyframes(layerNamed(animation, 'Square').ks.p)
    expect(position.length).toBeGreaterThan(4)
    expect(position.length).toBeLessThan(31)
    expect(moved(position[0], expectDefined(position.at(-1)))).toEqual([80, 0])
  })

  test('a hold keeps its value until the stretch ends', async () => {
    const graph = new SceneGraph()
    const frame = newFrame(graph)
    graph.createNode('RECTANGLE', frame.id, {
      name: 'Square',
      width: 10,
      height: 10,
      fills: [solid(0, 0, 0)],
      keyframeTracks: { opacity: track(float(1), float(0), easingPreset('HOLD')) }
    })
    const { animation } = await lottieOf(graph, frame.id)
    expect(keyframes(layerNamed(animation, 'Square').ks.o)).toEqual([
      { t: 0, s: [100], h: 1 },
      { t: 60, s: [0] }
    ])
  })

  test('a layer that turns past a whole turn keeps every turn', async () => {
    const graph = new SceneGraph()
    const frame = newFrame(graph)
    graph.createNode('RECTANGLE', frame.id, {
      name: 'Square',
      width: 10,
      height: 10,
      fills: [solid(0, 0, 0)],
      keyframeTracks: { 'motion/rotation': track(float(0), float(-720)) }
    })
    const { animation } = await lottieOf(graph, frame.id)
    const turn = keyframes(layerNamed(animation, 'Square').ks.r)
    expect(turn.map((key) => key.s)).toEqual([[0], [720]])
  })
})

describe('structure', () => {
  test('a frame with children is a composition clipped to its outline', async () => {
    const graph = new SceneGraph()
    const frame = newFrame(graph, { cornerRadius: 12, clipsContent: true })
    graph.createNode('RECTANGLE', frame.id, {
      name: 'Square',
      width: 10,
      height: 10,
      fills: [solid(0, 0, 0)]
    })
    const { animation } = await lottieOf(graph, frame.id)
    const [root] = animation.layers
    expect(root).toMatchObject({ ty: 0, hasMask: true })
    expect(root.ty === 0 && root.masksProperties?.[0].mode).toBe('a')
  })

  test('a looping timeline ends where it starts over, without its end frame', async () => {
    const graph = new SceneGraph()
    const frame = newFrame(graph, {
      timeline: { duration: 1, autoplay: true, loop: true, muted: false }
    })
    graph.createNode('RECTANGLE', frame.id, { width: 10, height: 10, fills: [solid(0, 0, 0)] })
    const { animation } = await lottieOf(graph, frame.id)
    expect(animation.op).toBe(60)
    expect(allLayers(animation).every((layer) => layer.op === 60)).toBe(true)
  })

  test('what Lottie cannot draw is left out and reported', async () => {
    const graph = new SceneGraph()
    const frame = newFrame(graph)
    graph.createNode('RECTANGLE', frame.id, {
      name: 'Shadowed',
      width: 10,
      height: 10,
      fills: [solid(0, 0, 0)],
      blendMode: 'MULTIPLY',
      effects: [
        {
          type: 'INNER_SHADOW',
          color: { r: 0, g: 0, b: 0, a: 0.5 },
          offset: { x: 0, y: 2 },
          radius: 4,
          spread: 0,
          visible: true,
          blendMode: 'NORMAL'
        }
      ]
    })
    const { warnings } = await lottieOf(graph, frame.id)
    expect(warnings.map((warning) => warning.code)).toEqual([
      'unsupported-effect',
      'unsupported-feature'
    ])
  })
})

/** Unpremultiplied RGBA of an animation at `time` seconds, as Skottie draws it. */
function skottiePixels(ck: CanvasKit, animation: LottieAnimation, time: number): Uint8Array {
  const player = ck.MakeManagedAnimation(JSON.stringify(animation))
  const surface = expectDefined(ck.MakeSurface(animation.w, animation.h), 'surface')
  try {
    player.seekFrame(time * animation.fr)
    player.render(surface.getCanvas(), ck.LTRBRect(0, 0, animation.w, animation.h))
    surface.flush()
    const image = surface.makeImageSnapshot()
    const pixels = image.readPixels(0, 0, {
      width: animation.w,
      height: animation.h,
      colorType: ck.ColorType.RGBA_8888,
      alphaType: ck.AlphaType.Unpremul,
      colorSpace: ck.ColorSpace.SRGB
    })
    image.delete()
    return expectDefined(pixels, 'pixels') as Uint8Array
  } finally {
    surface.dispose()
    player.delete()
  }
}

/** How much of a frame two Lottie players draw apart from the canvas, as shares of its pixels. */
interface Mismatch {
  skottie: number
  dotLottie: number
}

/**
 * The share of pixels where each player's frame and the canvas's differ, beside anti-aliasing:
 * Skottie, and the dotLottie player (ThorVG). The export must meet the Lottie 1.0 schema.
 */
async function mismatch(graph: SceneGraph, nodeId: string, times: number[]): Promise<Mismatch[]> {
  const pageId = graph.getPages()[0].id
  const drawn = await withHeadlessExport(async (renderer, ck) => {
    await renderer.prepareForExport(graph, pageId, [nodeId])
    const animation = expectDefined(renderNodeToLottie(renderer, graph, nodeId)).animation
    const frames = times.map((time) => ({
      ours: expectDefined(
        renderNodesToPixels(ck, renderer, graph, pageId, [nodeId], { scale: 1, time }),
        'canvas pixels'
      ),
      skottie: skottiePixels(ck, animation, time)
    }))
    return { animation, frames }
  })
  expect(lottieSpecErrors(drawn.animation)).toEqual([])
  const thorvg = await dotLottiePixels(drawn.animation, times)
  return drawn.frames.map(({ ours, skottie }, index) => {
    // Anti-aliased edges are left out: players draw a clip's or a scaled stroke's edge apart.
    const share = (theirs: Uint8Array) =>
      pixelmatch(ours.data, theirs, undefined, ours.width, ours.height, { threshold: 0.1 }) /
      (ours.width * ours.height)
    return { skottie: share(skottie), dotLottie: share(thorvg[index]) }
  })
}

/** Both players draw every moment as the canvas does, the dotLottie player within `dotLottie`. */
function expectDrawnAlike(shares: Mismatch[], { dotLottie = 0.001 } = {}) {
  for (const share of shares) {
    expect(share.skottie).toBeLessThan(0.001)
    expect(share.dotLottie).toBeLessThan(dotLottie)
  }
}

describe('Lottie players draw what the canvas draws', () => {
  const TIMES = [0, 0.25, 0.5, 0.8, 1]

  test('moving, turning, scaling and fading shapes with gradients and strokes', async () => {
    const graph = new SceneGraph()
    const frame = newFrame(graph, { width: 160, height: 120, cornerRadius: 16, clipsContent: true })
    graph.createNode('RECTANGLE', frame.id, {
      x: 10,
      y: 20,
      width: 40,
      height: 30,
      cornerRadius: 6,
      fills: [solid(0.9, 0.2, 0.3)],
      strokes: [{ ...solid(0, 0, 0.6), weight: 3, align: 'INSIDE' }],
      keyframeTracks: {
        'motion/translationX': track(float(0), float(90), easingPreset('EASE_IN')),
        'motion/rotation': track(float(0), float(-90), easingPreset('OUT_CUBIC')),
        opacity: track(float(1), float(0.4))
      }
    })
    graph.createNode('ELLIPSE', frame.id, {
      x: 60,
      y: 60,
      width: 50,
      height: 40,
      fills: [
        {
          type: 'GRADIENT_LINEAR',
          color: { r: 0, g: 0, b: 0, a: 1 },
          opacity: 1,
          visible: true,
          gradientStops: [
            { position: 0, color: { r: 0.1, g: 0.6, b: 0.9, a: 1 } },
            { position: 1, color: { r: 0.9, g: 0.9, b: 0.1, a: 1 } }
          ],
          gradientTransform: { m00: 1, m01: 0, m02: 0, m10: 0, m11: 1, m12: 0 }
        }
      ],
      strokes: [{ ...solid(0.2, 0.2, 0.2), weight: 2, align: 'CENTER' }],
      keyframeTracks: {
        'motion/scale': track(
          { type: 'VECTOR', value: { x: 1, y: 1 } },
          { type: 'VECTOR', value: { x: 1.6, y: 0.8 } },
          easingPreset('INOUT_CUBIC')
        ),
        'fills/0/opacity': track(float(1), float(0.3))
      }
    })
    graph.createNode('RECTANGLE', frame.id, {
      x: 120,
      y: 10,
      width: 20,
      height: 20,
      fills: [solid(0.1, 0.7, 0.3)],
      keyframeTracks: {
        width: track(float(20), float(36), easingPreset('SPRING_PRESET_ONE')),
        cornerRadius: track(float(0), float(10))
      }
    })
    expectDrawnAlike(await mismatch(graph, frame.id, TIMES))
  })

  test('a trimmed path and a nested frame that fades with its children', async () => {
    const graph = new SceneGraph()
    const frame = newFrame(graph)
    const vector = graph.createNode('VECTOR', frame.id, {
      x: 10,
      y: 10,
      width: 60,
      height: 40,
      strokes: [{ ...solid(0.1, 0.1, 0.8), weight: 4, align: 'CENTER' }],
      strokeCap: 'ROUND',
      vectorNetwork: {
        vertices: [
          { x: 0, y: 40 },
          { x: 30, y: 0 },
          { x: 60, y: 40 }
        ],
        segments: [
          { start: 0, end: 1, tangentStart: { x: 0, y: 0 }, tangentEnd: { x: 0, y: 0 } },
          { start: 1, end: 2, tangentStart: { x: 0, y: 0 }, tangentEnd: { x: 0, y: 0 } }
        ],
        regions: []
      },
      keyframeTracks: { 'motion/trimEnd': track(float(0), float(1), easingPreset('EASE_IN')) }
    })
    expect(vector.type).toBe('VECTOR')
    const card = graph.createNode('FRAME', frame.id, {
      x: 70,
      y: 30,
      width: 40,
      height: 40,
      fills: [solid(0.95, 0.8, 0.2)],
      keyframeTracks: { opacity: track(float(0), float(1)) }
    })
    graph.createNode('ELLIPSE', card.id, {
      x: 20,
      y: 20,
      width: 30,
      height: 30,
      fills: [solid(0.3, 0.1, 0.5)]
    })
    expectDrawnAlike(await mismatch(graph, frame.id, TIMES))
  })
})

/**
 * A `width` × `height` PNG shading from red at its left to blue at its right and lighter down, a
 * picture without hard edges, which renderers would sample apart.
 */
async function shadedPNG(width: number, height: number): Promise<Uint8Array> {
  const ck = await getCanvasKit()
  const surface = expectDefined(ck.MakeSurface(width, height), 'surface')
  const paint = new ck.Paint()
  const across = ck.Shader.MakeLinearGradient(
    [0, 0],
    [width, 0],
    [ck.Color4f(0.9, 0.1, 0.1, 1), ck.Color4f(0.1, 0.2, 0.9, 1)],
    null,
    ck.TileMode.Clamp
  )
  paint.setShader(across)
  surface.getCanvas().drawRect(ck.XYWHRect(0, 0, width, height), paint)
  const down = ck.Shader.MakeLinearGradient(
    [0, 0],
    [0, height],
    [ck.Color4f(1, 1, 1, 0), ck.Color4f(1, 1, 1, 0.6)],
    null,
    ck.TileMode.Clamp
  )
  paint.setShader(down)
  surface.getCanvas().drawRect(ck.XYWHRect(0, 0, width, height), paint)
  across.delete()
  down.delete()
  paint.delete()
  const image = surface.makeImageSnapshot()
  const bytes = expectDefined(image.encodeToBytes(), 'PNG')
  image.delete()
  surface.dispose()
  return bytes
}

describe('Lottie players draw effects as the canvas does', () => {
  test('a drop shadow that moves and a layer blur that grows', async () => {
    const graph = new SceneGraph()
    const frame = newFrame(graph, { width: 160, height: 120 })
    const effect = { visible: true, blendMode: 'NORMAL' as const, spread: 0 }
    graph.createNode('RECTANGLE', frame.id, {
      x: 20,
      y: 30,
      width: 50,
      height: 40,
      cornerRadius: 8,
      fills: [solid(0.2, 0.4, 0.9)],
      effects: [
        {
          ...effect,
          type: 'DROP_SHADOW',
          radius: 10,
          offset: { x: 4, y: 8 },
          color: { r: 0, g: 0, b: 0, a: 0.5 }
        }
      ],
      keyframeTracks: {
        'effects/0/offsetY': track(float(8), float(16), easingPreset('OUT_CUBIC')),
        'effects/0/radius': track(float(10), float(20))
      }
    })
    graph.createNode('ELLIPSE', frame.id, {
      x: 90,
      y: 30,
      width: 50,
      height: 50,
      fills: [solid(0.9, 0.3, 0.5)],
      effects: [
        {
          ...effect,
          type: 'LAYER_BLUR',
          radius: 4,
          offset: { x: 0, y: 0 },
          color: { r: 0, g: 0, b: 0, a: 1 }
        }
      ],
      keyframeTracks: { 'effects/0/radius': track(float(4), float(16), easingPreset('EASE_IN')) }
    })
    const { animation, warnings } = await lottieOf(graph, frame.id)
    expect(warnings).toEqual([])
    // Top first: the blurred circle over the shadowed box.
    expect(
      allLayers(animation)
        .flatMap((layer) => layer.ef ?? [])
        .map((ef) => ef.nm)
    ).toEqual(['Gaussian Blur', 'Drop Shadow'])
    expectDrawnAlike(await mismatch(graph, frame.id, [0, 0.5, 1]))
  })
})

describe('Lottie players draw text and images as the canvas does', () => {
  const TIMES = [0, 0.5, 1]

  test('text, as outlines, moving and changing colour', async () => {
    const graph = new SceneGraph()
    const frame = newFrame(graph, { width: 200, height: 80, clipsContent: true })
    const text = graph.createNode('TEXT', frame.id, {
      name: 'Title',
      x: 10,
      y: 20,
      text: 'Lottie',
      fontFamily: 'Inter',
      fontSize: 32,
      textAutoResize: 'WIDTH_AND_HEIGHT',
      fills: [solid(0.1, 0.1, 0.1)],
      keyframeTracks: {
        'motion/translationX': track(float(0), float(60), easingPreset('INOUT_CUBIC')),
        'fills/0/color': track(
          { type: 'COLOR', value: { r: 0.1, g: 0.1, b: 0.1, a: 1 } },
          { type: 'COLOR', value: { r: 0.8, g: 0.2, b: 0.5, a: 1 } }
        )
      }
    })
    // The glyphs are outlines: each letter at least one contour.
    const { animation } = expectDefined(await exportLottieDocument(graph, frame.id))
    const title = layerNamed(animation, 'Title')
    const contours = JSON.stringify(title).match(/"ty":"sh"/g) ?? []
    expect(contours.length).toBeGreaterThanOrEqual(6)
    expect(text.type).toBe('TEXT')
    expectDrawnAlike(await mismatch(graph, frame.id, TIMES))
  })

  test('image fills, filling and fitting their layers', async () => {
    const graph = new SceneGraph()
    const bytes = await shadedPNG(40, 20)
    const hash = computeImageHash(bytes)
    graph.images.set(hash, bytes)
    const frame = newFrame(graph)
    const image = (mode: 'FILL' | 'FIT'): Fill => ({
      type: 'IMAGE',
      color: { r: 0, g: 0, b: 0, a: 1 },
      opacity: 1,
      visible: true,
      imageHash: hash,
      imageScaleMode: mode
    })
    graph.createNode('RECTANGLE', frame.id, {
      x: 10,
      y: 10,
      width: 40,
      height: 40,
      cornerRadius: 8,
      fills: [solid(0.9, 0.9, 0.9), image('FILL')],
      keyframeTracks: { 'motion/rotation': track(float(0), float(-45)) }
    })
    graph.createNode('ELLIPSE', frame.id, {
      x: 60,
      y: 20,
      width: 50,
      height: 40,
      fills: [image('FIT')],
      keyframeTracks: { opacity: track(float(1), float(0.5)) }
    })
    // The player softens a turned image's edge twice, once for the picture and once for the
    // outline it shows through, so one line of edge pixels is lighter than the canvas draws it.
    expectDrawnAlike(await mismatch(graph, frame.id, TIMES), { dotLottie: 0.01 })
  })
})

test('the Lottie format exports a layer as Lottie JSON', async () => {
  const graph = new SceneGraph()
  const frame = newFrame(graph)
  graph.createNode('RECTANGLE', frame.id, { width: 10, height: 10, fills: [solid(0, 0, 0)] })
  const io = new IORegistry(BUILTIN_IO_FORMATS)
  const result = await io.exportContent('lottie', {
    graph,
    target: { scope: 'node', nodeId: frame.id }
  })
  expect(result).toMatchObject({
    format: 'lottie',
    extension: 'json',
    mimeType: 'application/json'
  })
  expect(typeof result.data).toBe('string')
  expect(JSON.parse(String(result.data))).toMatchObject({ w: 120, h: 80, fr: 60, op: 61 })
})
