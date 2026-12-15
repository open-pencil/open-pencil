import { expect } from 'bun:test'

import { LottieValidator } from '@lottie-animation-community/lottie-specs'
import schema from '@lottie-animation-community/lottie-specs/src/data/lottie.schema.json'
import { DotLottie } from '@lottiefiles/dotlottie-web'
import { Ajv2020 } from 'ajv/dist/2020'
import pixelmatch from 'pixelmatch'

import type { CanvasKit } from '@open-pencil/canvaskit'
import { SceneGraph, type Fill, type SceneNode } from '@open-pencil/scene-graph'
import { withLottie } from '@open-pencil/scene-graph/lottie'
import type { KeyframeTrack, KeyframeValue } from '@open-pencil/scene-graph/motion'
import { easingPreset } from '@open-pencil/scene-graph/variables'
import { expectDefined } from '@open-pencil/test-support/assert'

import { getCanvasKit } from '#core/canvaskit'
import { dotLottieArchive, renderNodeToLottie } from '#core/io/formats/lottie'
import type {
  LottieAnimation,
  LottieKeyframe,
  LottieLayer,
  LottieProperty,
  LottieValue
} from '#core/io/formats/lottie'
import { importLottie, type LottieImportWarning } from '#core/io/formats/lottie/import'
import { identityTransform } from '#core/io/formats/lottie/transform'
import { renderNodesToPixels, withHeadlessExport, type RasterPixels } from '#core/io/formats/raster'

/**
 * The share of a frame's pixels that a player draws apart from the canvas. Anti-aliased edges
 * are left out: players draw a clip's or a scaled stroke's edge apart.
 */
function mismatchShare(ours: RasterPixels, theirs: Uint8Array): number {
  return (
    pixelmatch(ours.data, theirs, undefined, ours.width, ours.height, { threshold: 0.1 }) /
    (ours.width * ours.height)
  )
}

/** How long the dotLottie player may take to load an animation before a test gives up. */
const PLAYER_LOAD_DEADLINE_MS = 10_000

const validator = new LottieValidator(Ajv2020, schema)

/** What the Lottie 1.0 schema finds wrong with an animation, as "path: message" lines. */
export function lottieSpecErrors(animation: LottieAnimation): string[] {
  return validator
    .validate(animation, false)
    .filter((error) => error.type === 'error')
    .map((error) => `${error.path}: ${error.message}`)
}

// The player's WebAssembly ships beside its module, which the package's exports do not name.
DotLottie.setWasmUrl(
  new URL('./dotlottie-player.wasm', import.meta.resolve('@lottiefiles/dotlottie-web')).href
)

/**
 * Unpremultiplied RGBA of an animation at each of `times` seconds, as the dotLottie player
 * (ThorVG) draws it into a buffer of the animation's size.
 */
export async function dotLottiePixels(
  animation: LottieAnimation,
  times: number[],
  archive?: Uint8Array
): Promise<Uint8Array[]> {
  const player = new DotLottie({
    canvas: { width: animation.w, height: animation.h },
    // A `.lottie` archive of the animation when given, which the player unpacks itself.
    data: archive ? archive.slice().buffer : JSON.stringify(animation),
    autoplay: false,
    useFrameInterpolation: true
  })
  try {
    await new Promise<void>((resolve, reject) => {
      player.addEventListener('load', () => resolve())
      player.addEventListener('loadError', ({ error }) => reject(error))
      AbortSignal.timeout(PLAYER_LOAD_DEADLINE_MS).addEventListener('abort', () =>
        reject(new Error('The dotLottie player did not load the animation'))
      )
    })
    return times.map((time) => {
      player.setFrame(time * animation.fr)
      const buffer = player.buffer
      if (!buffer) throw new Error('The dotLottie player drew nothing')
      // The player draws into one buffer it reuses for every frame.
      return new Uint8Array(buffer)
    })
  } finally {
    player.destroy()
  }
}

export const solid = (r: number, g: number, b: number, a = 1): Fill => ({
  type: 'SOLID',
  color: { r, g, b, a },
  opacity: 1,
  visible: true
})

export const float = (value: number): KeyframeValue => ({ type: 'FLOAT', value })

export function track(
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

export function newFrame(graph: SceneGraph, fields: Partial<SceneNode> = {}) {
  return graph.createNode('FRAME', graph.getPages()[0].id, {
    width: 120,
    height: 80,
    fills: [solid(1, 1, 1)],
    timeline: { duration: 1, autoplay: true, loop: false, muted: false },
    ...fields
  })
}

/** A layer's Lottie export, which must meet the Lottie 1.0 schema. */
export async function lottieOf(graph: SceneGraph, nodeId: string) {
  const result = await withHeadlessExport(async (renderer) =>
    expectDefined(renderNodeToLottie(renderer, graph, nodeId))
  )
  expect(lottieSpecErrors(result.animation)).toEqual([])
  return result
}

/** Every layer of the animation, its compositions' included, depth first. */
export function allLayers(animation: LottieAnimation): LottieLayer[] {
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

export function layerNamed(animation: LottieAnimation, name: string): LottieLayer {
  return expectDefined(
    allLayers(animation).find((layer) => layer.nm === name),
    name
  )
}

export function keyframes<T extends LottieValue>(property: LottieProperty<T>): LottieKeyframe<T>[] {
  if (property.a !== 1) throw new Error('Not animated')
  return property.k
}

/** How far a position moves from one keyframe to another. */
export const moved = (from: LottieKeyframe<number[]>, to: LottieKeyframe<number[]>) =>
  to.s.map((value, index) => value - from.s[index])

/** Unpremultiplied RGBA of an animation at `time` seconds, as Skottie draws it. */
/** What a player needs of an animation to draw it: its size and rate, with the rest of the file. */
export type PlayedAnimation = Pick<LottieAnimation, 'w' | 'h' | 'fr'>

export function skottiePixels(ck: CanvasKit, animation: PlayedAnimation, time: number): Uint8Array {
  const player = ck.MakeManagedAnimation(JSON.stringify(animation))
  try {
    const surface = expectDefined(ck.MakeSurface(animation.w, animation.h), 'surface')
    try {
      player.seekFrame(time * animation.fr)
      player.render(surface.getCanvas(), ck.LTRBRect(0, 0, animation.w, animation.h))
      surface.flush()
      const image = surface.makeImageSnapshot()
      try {
        const pixels = image.readPixels(0, 0, {
          width: animation.w,
          height: animation.h,
          colorType: ck.ColorType.RGBA_8888,
          alphaType: ck.AlphaType.Unpremul,
          colorSpace: ck.ColorSpace.SRGB
        })
        return expectDefined(pixels, 'pixels') as Uint8Array
      } finally {
        image.delete()
      }
    } finally {
      surface.dispose()
    }
  } finally {
    player.delete()
  }
}

/** How much of a frame two Lottie players draw apart from the canvas, as shares of its pixels. */
export interface Mismatch {
  skottie: number
  dotLottie: number
}

/**
 * The share of pixels where each player's frame and the canvas's differ, beside anti-aliasing:
 * Skottie, and the dotLottie player (ThorVG), which plays the animation's `.lottie` archive
 * instead with `archive`. The export must meet the Lottie 1.0 schema.
 */
export async function mismatch(
  graph: SceneGraph,
  nodeId: string,
  times: number[],
  { archive = false } = {}
): Promise<Mismatch[]> {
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
  const thorvg = await dotLottiePixels(
    drawn.animation,
    times,
    archive ? dotLottieArchive(drawn.animation) : undefined
  )
  return drawn.frames.map(({ ours, skottie }, index) => {
    return { skottie: mismatchShare(ours, skottie), dotLottie: mismatchShare(ours, thorvg[index]) }
  })
}

/** Both players draw every moment as the canvas does, the dotLottie player within `dotLottie`. */
export function expectDrawnAlike(shares: Mismatch[], { dotLottie = 0.001 } = {}) {
  for (const share of shares) {
    expect(share.skottie).toBeLessThan(0.001)
    expect(share.dotLottie).toBeLessThan(dotLottie)
  }
}

/**
 * A `width` × `height` PNG shading from red at its left to blue at its right and lighter down, a
 * picture without hard edges, which renderers would sample apart.
 */
export async function shadedPNG(width: number, height: number): Promise<Uint8Array> {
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
  const down = ck.Shader.MakeLinearGradient(
    [0, 0],
    [0, height],
    [ck.Color4f(1, 1, 1, 0), ck.Color4f(1, 1, 1, 0.6)],
    null,
    ck.TileMode.Clamp
  )
  try {
    paint.setShader(across)
    surface.getCanvas().drawRect(ck.XYWHRect(0, 0, width, height), paint)
    paint.setShader(down)
    surface.getCanvas().drawRect(ck.XYWHRect(0, 0, width, height), paint)
    const image = surface.makeImageSnapshot()
    try {
      return expectDefined(image.encodeToBytes(), 'PNG')
    } finally {
      image.delete()
    }
  } finally {
    across.delete()
    down.delete()
    paint.delete()
    surface.dispose()
  }
}

/** A Lottie animation of a red square crossing a 100 × 50 box in a second, at 60 frames a second. */
export const SLIDE_ANIMATION: LottieAnimation = {
  v: '5.12.0',
  fr: 60,
  ip: 0,
  op: 60,
  w: 100,
  h: 50,
  assets: [],
  layers: [
    {
      ty: 4,
      ind: 1,
      ip: 0,
      op: 60,
      st: 0,
      ks: {
        ...identityTransform(),
        p: {
          a: 1,
          k: [
            { t: 0, s: [10, 25], o: { x: 0, y: 0 }, i: { x: 1, y: 1 } },
            { t: 60, s: [90, 25] }
          ]
        }
      },
      shapes: [
        {
          ty: 'gr',
          it: [
            { ty: 'rc', p: { a: 0, k: [0, 0] }, s: { a: 0, k: [20, 20] }, r: { a: 0, k: 0 } },
            { ty: 'fl', c: { a: 0, k: [0.9, 0.1, 0.2] }, o: { a: 0, k: 100 }, r: 1 },
            { ty: 'tr', ...identityTransform() }
          ]
        }
      ]
    }
  ]
}

/**
 * The share of pixels where the canvas, drawing `animation` imported as layers, and Skottie,
 * playing the file itself, differ at each of `times` seconds, beside anti-aliasing.
 */
export async function importMismatch(
  animation: PlayedAnimation,
  times: number[]
): Promise<{
  shares: number[]
  warnings: LottieImportWarning[]
  graph: SceneGraph
  nodeId: string
}> {
  const graph = new SceneGraph()
  const pageId = graph.getPages()[0].id
  const { nodeId, warnings } = importLottie(graph, pageId, structuredClone(animation), {
    name: 'Imported',
    x: 0,
    y: 0
  })
  // Its layers are compared, not its file, which an unedited frame is drawn as.
  const frame = expectDefined(graph.getNode(nodeId))
  graph.updateNode(nodeId, { pluginData: withLottie(frame, null) })
  const shares = await withHeadlessExport(async (renderer, ck) =>
    times.map((time) => {
      const ours = expectDefined(
        renderNodesToPixels(ck, renderer, graph, pageId, [nodeId], { scale: 1, time }),
        'canvas pixels'
      )
      const theirs = skottiePixels(ck, animation, time)
      return mismatchShare(ours, theirs)
    })
  )
  return { shares, warnings, graph, nodeId }
}
