import { expect, test } from 'bun:test'

import { testRenderer } from '#core-tests/canvas/helpers'
import { decodePNG, exportedPixels, type Pixels } from '#core-tests/helpers/pixels'
import pixelmatch from 'pixelmatch'

import { getCanvasKit } from '@open-pencil/core/canvaskit'
import { FigmaAPI, type FigmaNodeProxy } from '@open-pencil/core/figma-api'
import { renderNodesToHTML } from '@open-pencil/core/io/formats/html'
import { readHTMLDocument } from '@open-pencil/core/io/formats/html/import'
import { compileScript } from '@open-pencil/core/tools'
import { SceneGraph, type SceneNode } from '@open-pencil/scene-graph'
import { SPACE_SHEET, TILT_SHEET } from '@open-pencil/test-support/figma/tilt-sheets'
import { readFixtureBytes } from '@open-pencil/test-support/paths'

const ck = await getCanvasKit()

/** The pixels of `picture` a cell covers. */
function cellPixels({ data, width }: Pixels, cell: SceneNode): Uint8Array {
  const pixels = new Uint8Array(cell.width * cell.height * 4)
  for (let row = 0; row < cell.height; row++) {
    const from = ((cell.y + row) * width + cell.x) * 4
    pixels.set(data.subarray(from, from + cell.width * 4), row * cell.width * 4)
  }
  return pixels
}

// Import leaves out blurs, blend modes, and masks drawn as SVG.
test.each([
  ['tilt', TILT_SHEET, ['masked', 'background blur', 'layer blur and opacity']],
  ['space', SPACE_SHEET, ['mask in a space', 'blended layers', 'background blur in a space']]
])('the %s sheet comes back from HTML as Figma draws it', async (name, script, unlike) => {
  const source = new SceneGraph()
  const root = (await compileScript(script)(new FigmaAPI(source))) as FigmaNodeProxy
  const { html } = await renderNodesToHTML(source, [root.id])
  const { graph } = await readHTMLDocument(html)
  const page = graph.getPages()[0]
  const ours = exportedPixels(ck, testRenderer(ck), graph, page.id, page.childIds)
  const figma = decodePNG(ck, readFixtureBytes(`figma-oracles/${name}.png`))
  const differing = source.getChildren(root.id).filter((cell) => {
    const [drawn, expected] = [ours, figma].map((picture) => cellPixels(picture, cell))
    const { width, height } = cell
    return pixelmatch(drawn, expected, undefined, width, height, { threshold: 0.2 }) > 0
  })
  expect(differing.map((cell) => cell.name)).toEqual(unlike)
})
