import { afterAll, beforeAll, describe, expect, spyOn, test } from 'bun:test'

import type { CanvasKit, Surface } from '@open-pencil/canvaskit'
import { SkiaRenderer } from '@open-pencil/core/canvas'
import { getCanvasKit } from '@open-pencil/core/canvaskit'
import { SceneGraph, type SceneNode, type Stroke } from '@open-pencil/scene-graph'
import { expectDefined } from '@open-pencil/test-support/assert'
import { polygonBlob } from '@open-pencil/test-support/geometry'

import { silhouetteBounds } from '#core/canvas/shadows/silhouette'
import { textStrokeOutline } from '#core/canvas/strokes/text'
import * as placed from '#core/canvas/text/placed'
import * as headless from '#core/io/formats/raster/headless'
import { withCanvasOutlines } from '#core/io/formats/svg/canvas-outlines'
import { renderNodesToLaidOutSVG } from '#core/io/formats/svg/text/layout'
import { prepareGraphFonts } from '#core/text/prepare'

const WIDTH = 160
const HEIGHT = 80
const ORIGIN = 20

const RED: Stroke = {
  type: 'SOLID',
  color: { r: 1, g: 0, b: 0, a: 1 },
  opacity: 1,
  visible: true,
  weight: 4,
  align: 'OUTSIDE'
}
const RED_PIXEL = [255, 0, 0]
const BLACK_PIXEL = [0, 0, 0]
const WHITE_PIXEL = [255, 255, 255]

let ck: CanvasKit
let surface: Surface
let renderer: SkiaRenderer

beforeAll(async () => {
  ck = await getCanvasKit()
  surface = expectDefined(ck.MakeSurface(WIDTH, HEIGHT), 'surface')
  renderer = new SkiaRenderer(ck, surface)
  await renderer.loadFonts()
})

afterAll(() => renderer.destroy())

/** A capital I in Inter at 48 px, one straight stem, on a white page; `props` change the text. */
async function strokedText(props: Partial<SceneNode> = {}) {
  const graph = new SceneGraph()
  const page = expectDefined(graph.getPages()[0], 'page')
  const node = graph.createNode('TEXT', page.id, {
    x: ORIGIN,
    y: 10,
    width: 120,
    height: 60,
    text: 'I',
    fontFamily: 'Inter',
    fontSize: 48,
    strokes: [RED],
    ...props
  })
  await prepareGraphFonts(graph, [node.id])
  return { graph, pageId: page.id, node }
}

function draw({ graph, pageId }: { graph: SceneGraph; pageId: string }) {
  renderer.pageId = pageId
  renderer.invalidateAllPictures()
  surface.getCanvas().clear(ck.WHITE)
  renderer.renderSceneToCanvas(surface.getCanvas(), graph, pageId)
  surface.flush()
  const image = surface.makeImageSnapshot()
  const pixels = expectDefined(
    image.readPixels(0, 0, {
      width: WIDTH,
      height: HEIGHT,
      colorType: ck.ColorType.RGBA_8888,
      alphaType: ck.AlphaType.Unpremul,
      colorSpace: ck.ColorSpace.SRGB
    }),
    'pixels'
  )
  image.delete()
  const at = (x: number, y: number) =>
    Array.from(pixels.slice((y * WIDTH + x) * 4, (y * WIDTH + x) * 4 + 3))
  return { at, row: (y: number) => Array.from({ length: WIDTH }, (_, x) => at(x, y)) }
}

/** How many pixels of a row are wholly one colour. */
function count(row: number[][], colour: number[]): number {
  return row.filter((pixel) => pixel.every((channel, index) => channel === colour[index])).length
}

const MIDDLE = 40

describe('a text made in the editor is stroked along its letters, not its box', () => {
  test('an outside stroke surrounds the letter and leaves its fill', async () => {
    const { at, row } = draw(await strokedText())
    const plain = draw(await strokedText({ strokes: [] })).row(MIDDLE)

    expect(count(row(MIDDLE), BLACK_PIXEL)).toBe(count(plain, BLACK_PIXEL))
    expect(count(row(MIDDLE), RED_PIXEL)).toBeGreaterThanOrEqual(6)
    // The box's right side, and its bottom edge past the letter.
    expect(at(ORIGIN + 121, MIDDLE)).toEqual(WHITE_PIXEL)
    expect(at(ORIGIN + 60, 71)).toEqual(WHITE_PIXEL)
  })

  test('an inside stroke stays within the letter', async () => {
    const inside = draw(await strokedText({ strokes: [{ ...RED, align: 'INSIDE', weight: 1 }] }))
    const plain = draw(await strokedText({ strokes: [] }))

    expect(count(inside.row(MIDDLE), WHITE_PIXEL)).toBe(count(plain.row(MIDDLE), WHITE_PIXEL))
    expect(count(inside.row(MIDDLE), BLACK_PIXEL)).toBeLessThan(
      count(plain.row(MIDDLE), BLACK_PIXEL)
    )
  })

  test('strokes of neighbouring letters do not add up', async () => {
    const strokes = [{ ...RED, opacity: 0.5, weight: 12 }]
    const { row } = draw(await strokedText({ text: 'II', fills: [], strokes }))
    const greens = row(MIDDLE).map(([, green]) => green)

    // Half-strength red over white, and none stronger where the letters' strokes overlap.
    expect(greens.filter((green) => green < 126)).toHaveLength(0)
    expect(greens.filter((green) => green < 129).length).toBeGreaterThan(20)
  })

  test('an underline is stroked too', async () => {
    const underlined = draw(await strokedText({ text: 'II', textDecoration: 'UNDERLINE' }))
    const plain = draw(await strokedText({ text: 'II' }))
    const widestRed = (drawn: typeof plain) =>
      Array.from({ length: HEIGHT }, (_, y) => count(drawn.row(y), RED_PIXEL))
        .slice(55)
        .reduce((widest, reds) => Math.max(widest, reds), 0)

    expect(widestRed(underlined)).toBeGreaterThan(widestRed(plain))
  })
})

test('a text edited after import is stroked along its new letters', async () => {
  const saved = {
    windingRule: 'NONZERO' as const,
    commandsBlob: polygonBlob([
      { x: 90, y: 10 },
      { x: 110, y: 10 },
      { x: 110, y: 50 },
      { x: 90, y: 50 }
    ])
  }
  const edited = draw(await strokedText({ strokeGeometry: [saved] }))
  const fresh = draw(await strokedText())

  expect(edited.row(MIDDLE)).toEqual(fresh.row(MIDDLE))
})

test('the stroke follows a change of text or weight', async () => {
  const scene = await strokedText()
  const before = draw(scene).row(MIDDLE)
  scene.graph.updateNode(scene.node.id, { text: 'II' })
  const longer = draw(scene).row(MIDDLE)
  scene.graph.updateNode(scene.node.id, { strokes: [{ ...RED, weight: 1 }] })
  const thinner = draw(scene).row(MIDDLE)

  expect(count(longer, RED_PIXEL)).toBeGreaterThan(count(before, RED_PIXEL))
  expect(count(thinner, RED_PIXEL)).toBeLessThan(count(longer, RED_PIXEL))
})

test('a stroke exports to SVG as its outline, one path per stroke', async () => {
  const blue: Stroke = { ...RED, color: { r: 0, g: 0, b: 1, a: 1 }, weight: 1, align: 'INSIDE' }
  const { graph, pageId, node } = await strokedText({ strokes: [RED, blue] })
  const svg = expectDefined(await renderNodesToLaidOutSVG(graph, pageId, [node.id]), 'SVG')
  const drawn = svg.replace(/<defs>.*<\/defs>/s, '')
  const paths = Array.from(drawn.matchAll(/<path\b[^>]*>/g), ([path]) => path)

  expect(paths).toHaveLength(2)
  expect(paths[0]).toContain('fill="#FF0000"')
  expect(paths[0]).toMatch(/ mask="url\(#mask\d+\)"/)
  expect(paths[1]).toContain('fill="#0000FF"')
  expect(paths[1]).toMatch(/ clip-path="url\(#clip\d+\)"/)
})

test('a square dash reaches past the stroke at the corners of its ends', async () => {
  const dashed: Stroke = { ...RED, dashPattern: [4, 4], join: 'ROUND' }
  const butt = await strokedText({ strokes: [{ ...dashed, cap: 'NONE' }] })
  const square = await strokedText({ strokes: [{ ...dashed, cap: 'SQUARE' }] })
  const left = ({ graph, node }: typeof butt) =>
    expectDefined(silhouetteBounds(graph, node, false), 'bounds').x

  expect(left(butt)).toBe(-4)
  expect(left(square)).toBeCloseTo(-4 * Math.SQRT2)
})

describe('text whose outlines are not known is stroked by Skia', () => {
  /** `scene` drawn as in a system font, which gives the renderer no outlines to follow. */
  function drawWithoutOutlines(scene: Awaited<ReturnType<typeof strokedText>>) {
    const glyphs = spyOn(placed, 'laidOutGlyphs').mockReturnValue(null)
    try {
      expect(textStrokeOutline(renderer, scene.graph, scene.node, RED)).toBeNull()
      return draw(scene)
    } finally {
      glyphs.mockRestore()
    }
  }

  const reds = (drawn: ReturnType<typeof draw>) =>
    Array.from({ length: HEIGHT }, (_, y) => count(drawn.row(y), RED_PIXEL)).reduce(
      (sum, value) => sum + value,
      0
    )

  test('it surrounds the letter and leaves its fill', async () => {
    const known = draw(await strokedText())
    const unknown = drawWithoutOutlines(await strokedText())

    expect(count(unknown.row(MIDDLE), BLACK_PIXEL)).toBe(count(known.row(MIDDLE), BLACK_PIXEL))
    expect(Math.abs(reds(unknown) - reds(known))).toBeLessThan(reds(known) * 0.05)
  })

  test('a checklist box is stroked in the stroke too', async () => {
    const list = {
      fills: [],
      textParagraphs: [{ listType: 'CHECKLIST' as const, indentation: 1 }]
    }
    const known = draw(await strokedText(list))
    const unknown = drawWithoutOutlines(await strokedText(list))

    expect(reds(known)).toBeGreaterThan(reds(draw(await strokedText({ fills: [] }))))
    expect(Math.abs(reds(unknown) - reds(known))).toBeLessThan(reds(known) * 0.05)
  })
})

test('a stroke too detailed for the cache still has an outline to export', async () => {
  // Fine dashes give few letters many points.
  const { graph, node } = await strokedText({ text: '@'.repeat(500) })
  const dashed: Stroke = { ...RED, dashPattern: [0.5, 0.5] }
  const outline = expectDefined(textStrokeOutline(renderer, graph, node, dashed), 'outline')

  expect(outline.band.countPoints()).toBeGreaterThan(1_000_000)
})

describe('an export whose renderer cannot start', () => {
  test('goes on without outlines, and reports its own errors', async () => {
    const { graph, node } = await strokedText()
    const start = spyOn(headless, 'headlessRenderer').mockRejectedValue(new Error('no surface'))
    try {
      expect(await withCanvasOutlines(graph, [node.id], async (outlines) => outlines)).toEqual({})
    } finally {
      start.mockRestore()
    }
    const failing = withCanvasOutlines(graph, [node.id], async () => {
      throw new Error('export failed')
    })
    await expect(failing).rejects.toThrow('export failed')
  })

  test('starts none for stroked text it writes as text', async () => {
    const { graph, node } = await strokedText()
    const outlines = await withCanvasOutlines(graph, [node.id], async (given) => given, {
      textStrokes: false
    })
    expect(outlines).toEqual({})
  })
})
