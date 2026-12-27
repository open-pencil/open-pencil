import { afterAll, describe, expect, test } from 'bun:test'

import { SkiaRenderer } from '@open-pencil/core/canvas'
import { getCanvasKit } from '@open-pencil/core/canvaskit'
import { renderNodesToImage } from '@open-pencil/core/io/formats/raster'
import { renderNodesToSVG } from '@open-pencil/core/io/formats/svg'
import { SceneGraph } from '@open-pencil/scene-graph'
import type { Color } from '@open-pencil/scene-graph/primitives'
import { expectDefined } from '@open-pencil/test-support/assert'

const ck = await getCanvasKit()
const renderer = new SkiaRenderer(ck, expectDefined(ck.MakeSurface(1, 1), 'surface'))
afterAll(() => renderer.destroy())

const RED: Color = { r: 1, g: 0, b: 0, a: 1 }
const BLUE: Color = { r: 0, g: 0, b: 1, a: 1 }

/** A row of two squares overlapping by 20, red first, stacked first on top or last on top. */
function overlappingRow(firstOnTop: boolean) {
  const graph = new SceneGraph()
  const pageId = graph.getPages()[0].id
  const row = graph.createNode('FRAME', pageId, {
    width: 60,
    height: 40,
    layoutMode: 'HORIZONTAL',
    itemSpacing: -20,
    itemReverseZIndex: firstOnTop,
    fills: []
  })
  for (const [x, color] of [
    [0, RED],
    [20, BLUE]
  ] as const) {
    graph.createNode('RECTANGLE', row.id, {
      x,
      width: 40,
      height: 40,
      fills: [{ type: 'SOLID', color, opacity: 1, visible: true }]
    })
  }
  return { graph, pageId, row }
}

/** The colour at the middle of the overlap. */
function overlapColor(firstOnTop: boolean): number[] {
  const { graph, pageId, row } = overlappingRow(firstOnTop)
  const png = expectDefined(
    renderNodesToImage(ck, renderer, graph, pageId, [row.id], { scale: 1, format: 'PNG' }),
    'png'
  )
  const image = expectDefined(ck.MakeImageFromEncoded(png), 'image')
  const pixel = expectDefined(
    image.readPixels(30, 20, {
      alphaType: ck.AlphaType.Unpremul,
      colorType: ck.ColorType.RGBA_8888,
      colorSpace: ck.ColorSpace.SRGB,
      width: 1,
      height: 1
    }),
    'pixel'
  )
  image.delete()
  return [...pixel]
}

describe('auto layout stacking', () => {
  test('draws the last layer on top', () => {
    expect(overlapColor(false)).toEqual([0, 0, 255, 255])
  })

  test('draws the first layer on top when the frame stacks it first', () => {
    expect(overlapColor(true)).toEqual([255, 0, 0, 255])
  })

  test('writes SVG in the order it draws', () => {
    const { graph, pageId, row } = overlappingRow(true)
    const svg = expectDefined(renderNodesToSVG(graph, pageId, [row.id]))
    expect(svg.indexOf('#0000FF')).toBeLessThan(svg.indexOf('#FF0000'))
  })
})
