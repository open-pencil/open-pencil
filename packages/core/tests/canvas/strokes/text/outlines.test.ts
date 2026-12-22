import { afterAll, beforeAll, describe, expect, test } from 'bun:test'

import type { CanvasKit, Surface } from '@open-pencil/canvaskit'
import { SkiaRenderer } from '@open-pencil/core/canvas'
import { getCanvasKit } from '@open-pencil/core/canvaskit'
import { SceneGraph, type SceneNode, type Stroke } from '@open-pencil/scene-graph'
import { expectDefined } from '@open-pencil/test-support/assert'
import { polygonBlob } from '@open-pencil/test-support/geometry'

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
