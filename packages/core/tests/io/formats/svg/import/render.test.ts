import { afterAll, describe, expect, test } from 'bun:test'

import { expectRgbaPixels } from '#core-tests/canvas/helpers'

import { SkiaRenderer } from '@open-pencil/core/canvas'
import { getCanvasKit } from '@open-pencil/core/canvaskit'
import { createSVGNodes, type SVGImportOptions } from '@open-pencil/core/io/formats/svg'
import { SceneGraph } from '@open-pencil/scene-graph'
import { expectDefined } from '@open-pencil/test-support/assert'

const WIDTH = 160
const HEIGHT = 48

const ck = await getCanvasKit()
const renderer = new SkiaRenderer(ck, expectDefined(ck.MakeSurface(WIDTH, HEIGHT), 'surface'))
await renderer.loadFonts()
afterAll(() => renderer.destroy())

async function renderSVG(svg: string, options?: SVGImportOptions): Promise<Uint8Array> {
  const graph = new SceneGraph()
  const page = expectDefined(graph.getPages()[0], 'page')
  const root = expectDefined(createSVGNodes(graph, page.id, svg, options), 'imported SVG root')
  await renderer.prepareForExport(graph, page.id, [root.id])
  renderer.pageId = page.id
  const canvas = renderer.surface.getCanvas()
  canvas.clear(ck.TRANSPARENT)
  renderer.renderSceneToCanvas(canvas, graph, page.id)
  renderer.surface.flush()
  const image = renderer.surface.makeImageSnapshot()
  try {
    return expectRgbaPixels(
      image.readPixels(0, 0, {
        width: WIDTH,
        height: HEIGHT,
        colorType: ck.ColorType.RGBA_8888,
        alphaType: ck.AlphaType.Unpremul,
        colorSpace: ck.ColorSpace.SRGB
      })
    ).slice()
  } finally {
    image.delete()
  }
}

function pixelAt(pixels: Uint8Array, x: number, y: number): [number, number, number, number] {
  const offset = (y * WIDTH + x) * 4
  return [pixels[offset], pixels[offset + 1], pixels[offset + 2], pixels[offset + 3]]
}

function regionPixels(
  pixels: Uint8Array,
  x0: number,
  y0: number,
  x1: number,
  y1: number
): Array<[number, number, number, number]> {
  const out: Array<[number, number, number, number]> = []
  for (let y = y0; y < y1; y++) {
    for (let x = x0; x < x1; x++) {
      out.push(pixelAt(pixels, x, y))
    }
  }
  return out
}

function expectPixelNear(
  actual: [number, number, number, number],
  expected: [number, number, number, number],
  tolerance = 2
): void {
  for (let channel = 0; channel < 4; channel++) {
    expect(Math.abs(actual[channel] - expected[channel])).toBeLessThanOrEqual(tolerance)
  }
}

describe('SVG import renders solid color alpha', () => {
  test('renders translucent and transparent fills with their effective alpha', async () => {
    const pixels = await renderSVG(
      `<svg viewBox="0 0 ${WIDTH} ${HEIGHT}" width="${WIDTH}" height="${HEIGHT}">` +
        '<rect x="0" y="0" width="40" height="48" fill="rgba(255, 0, 0, 0.5)"/>' +
        '<rect x="40" y="0" width="40" height="48" fill="#00ff0080"/>' +
        '<rect x="80" y="0" width="40" height="48" fill="rgba(255, 0, 0, 0.5)" fill-opacity="0.5"/>' +
        '<rect x="120" y="0" width="40" height="48" fill="transparent"/>' +
        '</svg>',
      { transparentFrame: true }
    )

    expectPixelNear(pixelAt(pixels, 20, 24), [255, 0, 0, 128])
    expectPixelNear(pixelAt(pixels, 60, 24), [0, 255, 0, 128])
    expectPixelNear(pixelAt(pixels, 100, 24), [255, 0, 0, 64])
    expect(pixelAt(pixels, 140, 24)).toEqual([0, 0, 0, 0])
  })

  test('renders translucent and transparent strokes with their effective alpha', async () => {
    const pixels = await renderSVG(
      `<svg viewBox="0 0 ${WIDTH} ${HEIGHT}" width="${WIDTH}" height="${HEIGHT}">` +
        '<path d="M10 24H40" fill="none" stroke="rgba(0, 0, 255, 0.5)" stroke-width="16"/>' +
        '<path d="M60 24H90" fill="none" stroke="rgba(0, 0, 255, 0.5)" stroke-opacity="0.5" stroke-width="16"/>' +
        '<path d="M110 24H140" fill="none" stroke="transparent" stroke-width="16"/>' +
        '</svg>',
      { transparentFrame: true }
    )

    expectPixelNear(pixelAt(pixels, 25, 24), [0, 0, 255, 128])
    expectPixelNear(pixelAt(pixels, 75, 24), [0, 0, 255, 64])
    expect(pixelAt(pixels, 125, 24)).toEqual([0, 0, 0, 0])
  })

  test('renders translucent and transparent text fills with their effective alpha', async () => {
    const pixels = await renderSVG(
      `<svg viewBox="0 0 ${WIDTH} ${HEIGHT}" width="${WIDTH}" height="${HEIGHT}">` +
        '<text x="8" y="36" font-family="Inter" font-size="36" font-weight="700" fill="rgba(255, 0, 0, 0.5)">H</text>' +
        '<text x="64" y="36" font-family="Inter" font-size="36" font-weight="700" fill="rgba(0, 0, 255, 0.5)" fill-opacity="0.5">H</text>' +
        '<text x="120" y="36" font-family="Inter" font-size="36" font-weight="700" fill="transparent">H</text>' +
        '</svg>',
      { transparentFrame: true }
    )

    const halfRed = regionPixels(pixels, 0, 0, 52, HEIGHT).filter(([, , , a]) => a > 0)
    expect(halfRed.length).toBeGreaterThan(20)
    const maxRedAlpha = halfRed.reduce((max, [, , , a]) => Math.max(max, a), 0)
    expect(maxRedAlpha).toBeGreaterThanOrEqual(124)
    expect(maxRedAlpha).toBeLessThanOrEqual(132)
    const redCore = halfRed.filter(([, , , a]) => a >= 120)
    expect(redCore.length).toBeGreaterThan(10)
    for (const [r, g, b] of redCore) {
      expect(r).toBeGreaterThanOrEqual(250)
      expect(g).toBeLessThanOrEqual(5)
      expect(b).toBeLessThanOrEqual(5)
    }

    const quarterBlue = regionPixels(pixels, 56, 0, 108, HEIGHT).filter(([, , , a]) => a > 0)
    expect(quarterBlue.length).toBeGreaterThan(20)
    const maxBlueAlpha = quarterBlue.reduce((max, [, , , a]) => Math.max(max, a), 0)
    expect(maxBlueAlpha).toBeGreaterThanOrEqual(60)
    expect(maxBlueAlpha).toBeLessThanOrEqual(68)
    const blueCore = quarterBlue.filter(([, , , a]) => a >= 58)
    expect(blueCore.length).toBeGreaterThan(10)
    for (const [r, g, b] of blueCore) {
      expect(r).toBeLessThanOrEqual(5)
      expect(g).toBeLessThanOrEqual(5)
      expect(b).toBeGreaterThanOrEqual(250)
    }

    const invisible = regionPixels(pixels, 112, 0, WIDTH, HEIGHT).filter(([, , , a]) => a > 0)
    expect(invisible).toHaveLength(0)
  })

  test('composites translucent fills, strokes, and text over the default white SVG frame', async () => {
    const pixels = await renderSVG(
      `<svg viewBox="0 0 ${WIDTH} ${HEIGHT}" width="${WIDTH}" height="${HEIGHT}">` +
        '<rect x="0" y="0" width="40" height="48" fill="rgba(255, 0, 0, 0.5)"/>' +
        '<rect x="40" y="0" width="40" height="48" fill="transparent"/>' +
        '<path d="M88 24H112" fill="none" stroke="rgba(0, 0, 255, 0.5)" stroke-width="16"/>' +
        '<text x="122" y="36" font-family="Inter" font-size="36" font-weight="700" fill="rgba(255, 0, 0, 0.5)">H</text>' +
        '</svg>'
    )

    expectPixelNear(pixelAt(pixels, 20, 24), [255, 128, 128, 255])
    expect(pixelAt(pixels, 60, 24)).toEqual([255, 255, 255, 255])
    expectPixelNear(pixelAt(pixels, 100, 24), [128, 128, 255, 255])

    const textInk = regionPixels(pixels, 118, 0, WIDTH, HEIGHT).filter(
      ([r, g, b]) => r === 255 && g < 240 && b < 240
    )
    expect(textInk.length).toBeGreaterThan(20)
    const minGreen = textInk.reduce((min, [, g]) => Math.min(min, g), 255)
    expect(minGreen).toBeGreaterThanOrEqual(124)
    expect(minGreen).toBeLessThanOrEqual(132)
  })
})
