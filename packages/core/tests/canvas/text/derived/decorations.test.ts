import { beforeAll, describe, expect, test } from 'bun:test'

import { exportedPixels } from '#core-tests/helpers/pixels'

import { SceneGraph } from '@open-pencil/scene-graph'
import { expectDefined } from '@open-pencil/test-support/assert'
import { rectBlob, rect } from '@open-pencil/test-support/geometry'

import { SkiaRenderer } from '#core/canvas/renderer/skia'
import { getCanvasKit } from '#core/canvaskit'

let ck: Awaited<ReturnType<typeof getCanvasKit>>

beforeAll(async () => {
  ck = await getCanvasKit()
})

/**
 * The highest coverage on the underline row at column `x` of a rendered text layer: 10px text
 * on a baseline at 12 is underlined from 13.99 to 14.67, as Figma places it.
 */
function underlineAlpha(pixels: ArrayLike<number>, width: number, x: number): number {
  return pixels[(14 * width + x) * 4 + 3]
}

describe('derived text decorations', () => {
  test('an underline ends where the glyphs end, not at the layer edge', () => {
    const graph = new SceneGraph()
    const page = graph.getPages()[0]
    const text = graph.createNode('TEXT', page.id, {
      width: 40,
      height: 24,
      text: 'x',
      fontFamily: '__MissingFont__',
      textDecoration: 'UNDERLINE',
      fills: [{ type: 'SOLID', color: { r: 0, g: 0, b: 0, a: 1 }, opacity: 1, visible: true }],
      derivedTextGlyphs: [
        {
          commandsBlob: rectBlob(rect(0, 0, 1, 1)),
          x: 2,
          y: 12,
          fontSize: 10,
          firstCharacter: 0,
          advance: 10
        }
      ]
    })
    const surface = expectDefined(ck.MakeSurface(1, 1), 'surface')
    const renderer = new SkiaRenderer(ck, surface)
    // The font is missing, so the saved glyphs are what draws the text.
    renderer.nodeFontReadiness = () => 'exhausted'

    try {
      const { data: pixels, width } = exportedPixels(ck, renderer, graph, page.id, [text.id])
      expect(underlineAlpha(pixels, width, 8)).toBeGreaterThan(0)
      expect(underlineAlpha(pixels, width, 30)).toBe(0)
    } finally {
      surface.delete()
    }
  })
})
