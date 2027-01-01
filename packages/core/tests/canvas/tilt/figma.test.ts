import { expect, test } from 'bun:test'

import { testRenderer } from '#core-tests/canvas/helpers'
import { decodePNG, exportedPixels, surfacePixels } from '#core-tests/helpers/pixels'
import pixelmatch from 'pixelmatch'

import { getCanvasKit } from '@open-pencil/core/canvaskit'
import { FigmaAPI, type FigmaNodeProxy } from '@open-pencil/core/figma-api'
import { compileScript } from '@open-pencil/core/tools'
import { SceneGraph } from '@open-pencil/scene-graph'
import { SPACE_SHEET, TILT_SHEET } from '@open-pencil/test-support/figma/tilt-sheets'
import { readFixtureBytes } from '@open-pencil/test-support/paths'

import { recordRenderChunk, RenderChunkIndex } from '#core/canvas/renderer/chunks'

const ck = await getCanvasKit()

/** Each sheet with Figma's PNG of it. */
const SHEETS = [
  { name: 'tilt', script: TILT_SHEET, width: 900, height: 820 },
  { name: 'space', script: SPACE_SHEET, width: 900, height: 1620 }
]

type Sheet = (typeof SHEETS)[number]

async function sheetGraph({ script }: Sheet) {
  const graph = new SceneGraph()
  const root = (await compileScript(script)(new FigmaAPI(graph))) as FigmaNodeProxy
  return { graph, rootId: root.id, pageId: graph.getPages()[0].id }
}

/** How many pixels differ by more than an edge's antialiasing does between two rasterizers. */
function differing(ours: Uint8Array, theirs: Uint8Array, { width, height }: Sheet) {
  return pixelmatch(ours, theirs, undefined, width, height, { threshold: 0.2 })
}

test.each(SHEETS)('the $name sheet draws as Figma draws it', async (sheet) => {
  const { graph, rootId, pageId } = await sheetGraph(sheet)
  const ours = exportedPixels(ck, testRenderer(ck), graph, pageId, [rootId])
  const figma = decodePNG(ck, readFixtureBytes(`figma-oracles/${sheet.name}.png`))
  expect([ours.width, ours.height]).toEqual([sheet.width, sheet.height])
  expect(differing(ours.data, figma.data, sheet)).toBe(0)
})

test.each(SHEETS)('tiles of the $name sheet draw as one drawing of it does', async (sheet) => {
  const { graph, pageId } = await sheetGraph(sheet)
  const whole = testRenderer(ck, sheet.width, sheet.height)
  whole.renderSceneToCanvas(whole.surface.getCanvas(), graph, pageId)
  const tiled = testRenderer(ck, sheet.width, sheet.height)
  const { index } = RenderChunkIndex.build(graph, pageId)
  // The sheet is split, so its cells are recorded apart from the frame that holds them.
  expect(index.size()).toBeGreaterThan(1)
  for (const chunk of index.search({ minX: 0, minY: 0, maxX: sheet.width, maxY: sheet.height })) {
    const { picture } = recordRenderChunk(tiled, graph, chunk)
    tiled.surface.getCanvas().drawPicture(picture)
    picture.delete()
  }
  const pixels = [whole, tiled].map((renderer) => surfacePixels(ck, renderer.surface).data)
  expect(differing(pixels[0], pixels[1], sheet)).toBe(0)
})
