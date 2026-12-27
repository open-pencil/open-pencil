import { afterAll, describe, expect, test } from 'bun:test'

import { unpremultipliedPixels } from '#core-tests/helpers/figma-rows'
import { loadInterRegular } from '#core-tests/helpers/flatten'
import { patternOf } from '#core-tests/helpers/patterns'

import type { Surface } from '@open-pencil/canvaskit'
import { SkiaRenderer } from '@open-pencil/core/canvas'
import { getCanvasKit } from '@open-pencil/core/canvaskit'
import { renderNodesToImage } from '@open-pencil/core/io/formats/raster'
import { SceneGraph, type Effect, type Fill, type SceneNode } from '@open-pencil/scene-graph'
import { expectDefined } from '@open-pencil/test-support/assert'

import { dithers, drawingScreen, drawsGrainOn } from '#core/canvas/dither/render'
import { drawingExport } from '#core/canvas/images/exporting'
import { drawAtDetail } from '#core/canvas/images/sampling'
import { sampleScenePixels } from '#core/editor/eyedropper'

const ck = await getCanvasKit()
await loadInterRegular()
const renderer = new SkiaRenderer(ck, expectDefined(ck.MakeSurface(1, 1)))
await renderer.loadFonts()
afterAll(() => renderer.destroy())

const WIDTH = 400
const HEIGHT = 400
const GROUND = 30
const TILE_SHIFT = { x: 37, y: 53 }
const PATTERN_SIZE = 61
const DITHER_REACH = 3
const ZOOMED_DETAIL = 8

const solid = (value: number): Fill => ({
  type: 'SOLID',
  color: { r: value, g: value, b: value, a: 1 },
  opacity: 1,
  visible: true
})

const glow = (radius: number, alpha: number): Effect => ({
  type: 'DROP_SHADOW',
  radius,
  spread: 0,
  offset: { x: 0, y: 0 },
  color: { r: 1, g: 0.75, b: 0.56, a: alpha },
  visible: true,
  blendMode: 'NORMAL',
  showShadowBehindNode: true
})

const fadingWhite: Fill = {
  type: 'GRADIENT_LINEAR',
  color: { r: 1, g: 1, b: 1, a: 1 },
  opacity: 1,
  visible: true,
  gradientStops: [
    { position: 0, color: { r: 1, g: 1, b: 1, a: 0.1 } },
    { position: 1, color: { r: 1, g: 1, b: 1, a: 0 } }
  ],
  gradientTransform: { m00: 1, m01: 0, m02: 0, m10: 0, m11: 1, m12: 0 }
}

interface GlowScene {
  graph: SceneGraph
  pageId: string
  frameId: string
}

function buildGlowsAndFadingGradient(): GlowScene {
  const graph = new SceneGraph()
  const pageId = graph.getPages()[0].id
  const frame = graph.createNode('FRAME', pageId, {
    width: WIDTH,
    height: HEIGHT,
    fills: [solid(GROUND / 255)]
  })
  graph.createNode('RECTANGLE', frame.id, {
    x: 100,
    y: 30,
    width: 200,
    height: 20,
    fills: [solid(1)],
    effects: [glow(16, 0.16), glow(8, 0.1), glow(4, 0.08)]
  })
  graph.createNode('RECTANGLE', frame.id, {
    x: 50,
    y: 140,
    width: 300,
    height: 40,
    fills: [fadingWhite]
  })
  graph.createNode('ELLIPSE', frame.id, {
    x: 100,
    y: 180,
    width: 200,
    height: 200,
    arcData: { startingAngle: 0, endingAngle: Math.PI, innerRadius: 0 },
    fills: [solid(1)],
    effects: [glow(16, 0.16)]
  })
  return { graph, pageId, frameId: frame.id }
}

type Pixels = ReturnType<typeof unpremultipliedPixels>

function readSurface(surface: Surface): Pixels {
  const image = surface.makeImageSnapshot()
  try {
    return unpremultipliedPixels(ck, image)
  } finally {
    image.delete()
  }
}

function buildFaintPattern(): GlowScene {
  const graph = new SceneGraph()
  const pageId = graph.getPages()[0].id
  const source = graph.createNode('RECTANGLE', pageId, {
    x: 500,
    width: PATTERN_SIZE,
    height: PATTERN_SIZE,
    fills: [fadingWhite]
  })
  const target = graph.createNode('RECTANGLE', pageId, {
    width: PATTERN_SIZE,
    height: PATTERN_SIZE,
    fills: [patternOf(source.id)]
  })
  return { graph, pageId, frameId: target.id }
}

const straight = (start: number, end: number) => ({
  start,
  end,
  tangentStart: { x: 0, y: 0 },
  tangentEnd: { x: 0, y: 0 }
})

type BuildLayer = (graph: SceneGraph, pageId: string) => { id: string }

function buildLayer(build: BuildLayer): GlowScene {
  const graph = new SceneGraph()
  const pageId = graph.getPages()[0].id
  return { graph, pageId, frameId: build(graph, pageId).id }
}

const castShadow = (radius: number, y: number): Effect => ({
  ...glow(radius, 0.8),
  offset: { x: 0, y },
  showShadowBehindNode: false
})

const vectorPastItsBox =
  (strokes: Fill[]): BuildLayer =>
  (graph, pageId) =>
    graph.createNode('VECTOR', pageId, {
      x: 150,
      y: 150,
      width: 40,
      height: 40,
      fills: [solid(1)],
      strokes: strokes.map((stroke) => ({ ...stroke, weight: 6, align: 'OUTSIDE' as const })),
      strokeWeight: 6,
      vectorNetwork: {
        vertices: [
          { x: -60, y: -60 },
          { x: 100, y: -40 },
          { x: 120, y: 120 },
          { x: -40, y: 100 }
        ],
        segments: [straight(0, 1), straight(1, 2), straight(2, 3), straight(3, 0)],
        regions: [{ windingRule: 'NONZERO', loops: [[0, 1, 2, 3]] }]
      },
      effects: [castShadow(10, 30)]
    })

const textPastItsBox =
  (props: Partial<SceneNode>, effect: Effect): BuildLayer =>
  (graph, pageId) =>
    graph.createNode('TEXT', pageId, {
      x: 150,
      y: 100,
      fontFamily: 'Inter',
      fontSize: 14,
      fills: [solid(1)],
      effects: [effect],
      ...props
    })

const LAYERS_PAST_THEIR_BOX: [string, BuildLayer][] = [
  ['a vector', vectorPastItsBox([])],
  ['a vector with an outside stroke', vectorPastItsBox([solid(0.5)])],
  [
    'text running past a fixed box',
    textPastItsBox(
      {
        width: 80,
        height: 14,
        textAutoResize: 'NONE',
        text: 'shadow '.repeat(12)
      },
      castShadow(4, 10)
    )
  ],
  [
    'a long word past a fixed width',
    textPastItsBox(
      { width: 30, height: 20, textAutoResize: 'HEIGHT', text: 'unbreakablewordrunningpast' },
      castShadow(2, 6)
    )
  ]
]

function drawPlain(scene: GlowScene): Pixels {
  const surface = expectDefined(ck.MakeSurface(WIDTH, HEIGHT))
  try {
    renderer.renderSceneToCanvas(surface.getCanvas(), scene.graph, scene.pageId)
    surface.flush()
    return readSurface(surface)
  } finally {
    surface.dispose()
  }
}

function samplePattern(sampler: SkiaRenderer, scene: GlowScene): Uint8Array {
  const centre = PATTERN_SIZE / 2
  return expectDefined(
    sampleScenePixels(ck, sampler, scene.graph, scene.pageId, centre, centre, PATTERN_SIZE)
  ).data
}

function withFreshRenderer<T>(use: (fresh: SkiaRenderer) => T): T {
  const fresh = new SkiaRenderer(ck, expectDefined(ck.MakeSurface(1, 1)))
  try {
    return use(fresh)
  } finally {
    fresh.destroy()
  }
}

function drawWithGrain(
  scene: GlowScene,
  shift = { x: 0, y: 0 },
  drawer: SkiaRenderer = renderer
): Pixels {
  const surface = expectDefined(ck.MakeSurface(WIDTH, HEIGHT))
  try {
    const canvas = surface.getCanvas()
    canvas.translate(-shift.x, -shift.y)
    drawer.dithering = true
    try {
      drawer.renderSceneToCanvas(canvas, scene.graph, scene.pageId)
    } finally {
      drawer.dithering = false
    }
    surface.flush()
    return readSurface(surface)
  } finally {
    surface.dispose()
  }
}

function drawPatternZoomedIn(scene: GlowScene, drawer: SkiaRenderer): Pixels {
  const side = PATTERN_SIZE * ZOOMED_DETAIL
  const surface = expectDefined(ck.MakeSurface(side, side))
  try {
    const canvas = surface.getCanvas()
    canvas.scale(ZOOMED_DETAIL, ZOOMED_DETAIL)
    drawer.dithering = true
    try {
      drawAtDetail(drawer, ZOOMED_DETAIL, () =>
        drawer.renderSceneToCanvas(canvas, scene.graph, scene.pageId)
      )
    } finally {
      drawer.dithering = false
    }
    surface.flush()
    return readSurface(surface)
  } finally {
    surface.dispose()
  }
}

function exportPNG(scene: GlowScene): Uint8Array {
  return expectDefined(
    renderNodesToImage(ck, renderer, scene.graph, scene.pageId, [scene.frameId], {
      scale: 1,
      format: 'PNG',
      trimTransparent: false
    })
  )
}

function decode(png: Uint8Array): Pixels {
  const image = expectDefined(ck.MakeImageFromEncoded(png))
  try {
    return unpremultipliedPixels(ck, image)
  } finally {
    image.delete()
  }
}

const red = (pixels: Pixels, x: number, y: number) => pixels[(y * WIDTH + x) * 4]

function levels(values: number[]): number {
  return new Set(values).size
}

function range(from: number, to: number): number[] {
  return Array.from({ length: to - from }, (_, index) => from + index)
}

function glowRowsWithGrain(pixels: Pixels): number {
  return range(14, 28).filter((y) => levels(range(130, 270).map((x) => red(pixels, x, y))) > 1)
    .length
}

function gradientColumnsWithGrain(pixels: Pixels): number {
  return range(60, 340).filter((x) => levels(range(145, 175).map((y) => red(pixels, x, y))) > 1)
    .length
}

const exported = exportPNG(buildGlowsAndFadingGradient())
const scene = buildGlowsAndFadingGradient()
const screen = drawWithGrain(scene)

describe('who draws grain', () => {
  test('a GPU surface does, a CPU raster does not', () => {
    expect(drawsGrainOn({ reportBackendTypeIsGPU: () => true })).toBe(true)
    expect(drawsGrainOn({ reportBackendTypeIsGPU: () => false })).toBe(false)
  })

  test('a screen frame on a CPU raster draws none', () => {
    expect(drawingScreen(renderer, () => dithers(renderer))).toBe(false)
  })

  test('an export draws none, even from inside a screen frame', () => {
    renderer.dithering = true
    try {
      expect(dithers(renderer)).toBe(true)
      expect(drawingExport(renderer.images, null, () => dithers(renderer))).toBe(false)
    } finally {
      renderer.dithering = false
    }
  })
})

describe('the screen, as Figma draws faint shadows and gradients', () => {
  test('breaks a glow into grain along its edge, where it is the same all the way along', () => {
    expect(glowRowsWithGrain(screen)).toBeGreaterThanOrEqual(8)
  })

  test('breaks the glow of a shape drawn whole into grain too', () => {
    const rowsWithGrain = range(262, 280).filter(
      (y) => levels(range(170, 230).map((x) => red(screen, x, y))) > 1
    )
    expect(rowsWithGrain.length).toBeGreaterThanOrEqual(6)
  })

  test('breaks a faint gradient into grain across it, where it is the same all the way down', () => {
    expect(gradientColumnsWithGrain(screen)).toBeGreaterThan(150)
  })

  test('leaves the ground and the solid bar exactly as they are', () => {
    const ground = range(0, 8).flatMap((y) => range(0, WIDTH).map((x) => red(screen, x, y)))
    const bar = range(32, 48).flatMap((y) => range(102, 298).map((x) => red(screen, x, y)))
    expect(levels(ground)).toBe(1)
    expect(ground[0]).toBe(GROUND)
    expect(levels(bar)).toBe(1)
    expect(bar[0]).toBe(255)
  })

  test('draws the same grain every time', () => {
    expect(drawWithGrain(buildGlowsAndFadingGradient())).toEqual(screen)
  })

  test.each(LAYERS_PAST_THEIR_BOX)('keeps the whole shadow of %s', (_, build) => {
    const plain = drawPlain(buildLayer(build))
    const grained = drawWithGrain(buildLayer(build))
    const alpha = (pixels: Pixels, index: number) => pixels[index * 4 + 3]
    const farApart = range(0, WIDTH * HEIGHT).filter(
      (index) => Math.abs(alpha(plain, index) - alpha(grained, index)) > DITHER_REACH
    )
    expect(farApart).toEqual([])
  })

  test('lines the grain up across tiles drawn at another offset', () => {
    const shifted = drawWithGrain(scene, TILE_SHIFT)
    const mismatchedRows = range(0, HEIGHT - TILE_SHIFT.y).filter((y) =>
      range(0, WIDTH - TILE_SHIFT.x).some(
        (x) => red(shifted, x, y) !== red(screen, x + TILE_SHIFT.x, y + TILE_SHIFT.y)
      )
    )
    expect(mismatchedRows).toEqual([])
  })
})

describe('an export', () => {
  test('draws no grain', () => {
    const pixels = decode(exported)
    expect(glowRowsWithGrain(pixels)).toBe(0)
    expect(gradientColumnsWithGrain(pixels)).toBe(0)
  })

  test('draws the same bytes after the screen recorded its pictures with grain', () => {
    expect(exportPNG(scene)).toEqual(exported)
  })
})

describe('a pattern tile', () => {
  test('drawn with grain on the screen is not sampled by the eyedropper', () => {
    const pattern = buildFaintPattern()
    drawWithGrain(pattern)
    expect(samplePattern(renderer, pattern)).toEqual(
      withFreshRenderer((fresh) => samplePattern(fresh, buildFaintPattern()))
    )
  })

  test('sampled without grain is not drawn on the screen', () => {
    withFreshRenderer((sampler) => {
      const pattern = buildFaintPattern()
      samplePattern(sampler, pattern)
      expect(drawWithGrain(pattern, undefined, sampler)).toEqual(
        withFreshRenderer((fresh) => drawWithGrain(buildFaintPattern(), undefined, fresh))
      )
    })
  })

  test('drawn with grain at one zoom draws finer grain once zoomed in', () => {
    withFreshRenderer((drawer) => {
      const pattern = buildFaintPattern()
      drawWithGrain(pattern, undefined, drawer)
      expect(drawPatternZoomedIn(pattern, drawer)).toEqual(
        withFreshRenderer((fresh) => drawPatternZoomedIn(buildFaintPattern(), fresh))
      )
    })
  })
})
