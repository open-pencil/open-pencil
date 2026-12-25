import { beforeAll, describe, expect, test } from 'bun:test'

import { derivedGlyphRenderer } from '#core-tests/canvas/text/derived/helpers'
import { exportedPixels } from '#core-tests/helpers/pixels'
import { savedGlyphs } from '#core-tests/helpers/saved-glyphs'

import { getCanvasKit } from '@open-pencil/core/canvaskit'
import { SceneGraph } from '@open-pencil/scene-graph'
import { pixelLength } from '@open-pencil/scene-graph/text'
import { solid } from '@open-pencil/test-support/paints'

let ck: Awaited<ReturnType<typeof getCanvasKit>>

beforeAll(async () => {
  ck = await getCanvasKit()
})

describe('derived text underlines', () => {
  test('draws underlines for Figma-derived text decorations', async () => {
    const graph = new SceneGraph()
    const page = graph.getPages()[0]
    const text = graph.createNode('TEXT', page.id, {
      width: 20,
      height: 24,
      text: 'x',
      fontFamily: '__MissingFont__',
      textDecoration: 'UNDERLINE',
      fills: [solid(0, 0, 0)],
      derivedTextGlyphs: savedGlyphs('x')
    })

    const { surface, renderer } = derivedGlyphRenderer(ck)

    try {
      const { data: pixels, width } = exportedPixels(ck, renderer, graph, page.id, [text.id])
      // 10px text on a baseline at 12 is underlined from 13.99 to 14.67, as Figma places it.
      expect(pixels[(14 * width + 6) * 4 + 3]).toBeGreaterThan(0)
    } finally {
      surface.delete()
    }
  })

  test('does not draw base derived underlines through NONE style runs', async () => {
    const graph = new SceneGraph()
    const page = graph.getPages()[0]
    const text = graph.createNode('TEXT', page.id, {
      width: 60,
      height: 28,
      text: 'on off',
      fontFamily: '__MissingFont__',
      textDecoration: 'UNDERLINE',
      styleRuns: [
        {
          start: 3,
          length: 3,
          style: { textDecoration: 'NONE' }
        }
      ],
      fills: [solid(0, 0, 0)],
      derivedTextGlyphs: savedGlyphs('on off')
    })

    const { surface, renderer } = derivedGlyphRenderer(ck)

    try {
      const { data: pixels, width } = exportedPixels(ck, renderer, graph, page.id, [text.id])
      const leftUnderlineAlpha = pixels[(14 * width + 12) * 4 + 3] ?? 0
      const disabledUnderlineAlpha = pixels[(14 * width + 45) * 4 + 3] ?? 0
      expect(leftUnderlineAlpha).toBeGreaterThan(0)
      expect(disabledUnderlineAlpha).toBe(0)
    } finally {
      surface.delete()
    }
  })

  test('draws styled decoration runs for Figma-derived text', async () => {
    const graph = new SceneGraph()
    const page = graph.getPages()[0]
    const text = graph.createNode('TEXT', page.id, {
      width: 60,
      height: 28,
      text: 'red blue',
      fontFamily: '__MissingFont__',
      textDecoration: 'UNDERLINE',
      textDecorationStyle: 'WAVY',
      textDecorationThickness: pixelLength(2),
      textDecorationFills: [
        {
          type: 'SOLID',
          color: { r: 1, g: 0, b: 0, a: 1 },
          opacity: 1,
          visible: true
        }
      ],
      styleRuns: [
        {
          start: 4,
          length: 4,
          style: {
            textDecorationStyle: 'DOTTED',
            textDecorationThickness: pixelLength(3),
            textDecorationFills: [
              {
                type: 'SOLID',
                color: { r: 0, g: 0, b: 1, a: 1 },
                opacity: 1,
                visible: true
              }
            ]
          }
        }
      ],
      fills: [solid(0, 0, 0)],
      derivedTextGlyphs: savedGlyphs('red blue')
    })

    const { surface, renderer } = derivedGlyphRenderer(ck)

    try {
      const { data: pixels } = exportedPixels(ck, renderer, graph, page.id, [text.id])
      let redPixels = 0
      let bluePixels = 0
      for (let index = 0; index < pixels.length; index += 4) {
        const red = pixels[index] ?? 0
        const green = pixels[index + 1] ?? 0
        const blue = pixels[index + 2] ?? 0
        const alpha = pixels[index + 3] ?? 0
        if (alpha > 0 && red > 150 && green < 80 && blue < 80) redPixels++
        if (alpha > 0 && blue > 150 && red < 80 && green < 80) bluePixels++
      }

      expect(redPixels).toBeGreaterThan(0)
      expect(bluePixels).toBeGreaterThan(0)
    } finally {
      surface.delete()
    }
  })
})
