import { expect, test } from 'bun:test'

import { testRenderer } from '#core-tests/canvas/helpers'
import { decodePNG, exportedPixels, surfacePixels } from '#core-tests/helpers/pixels'
import pixelmatch from 'pixelmatch'

import { getCanvasKit } from '@open-pencil/core/canvaskit'
import { FigmaAPI, type FigmaNodeProxy } from '@open-pencil/core/figma-api'
import { compileScript } from '@open-pencil/core/tools'
import { SceneGraph } from '@open-pencil/scene-graph'
import { readFixtureBytes } from '@open-pencil/test-support/paths'

import { recordRenderChunk, RenderChunkIndex } from '#core/canvas/renderer/chunks'

import { TILT_SHEET } from './sheet'

const ck = await getCanvasKit()
const SHEET = { width: 900, height: 820 }

async function sheetGraph() {
  const graph = new SceneGraph()
  const root = (await compileScript(TILT_SHEET)(new FigmaAPI(graph))) as FigmaNodeProxy
  return { graph, rootId: root.id, pageId: graph.getPages()[0].id }
}

/** How many pixels differ by more than an edge's antialiasing does between two rasterizers. */
function differing(ours: Uint8Array, theirs: Uint8Array) {
  const { width, height } = SHEET
  return pixelmatch(ours, theirs, undefined, width, height, { threshold: 0.2 })
}

test('3D transforms draw as Figma draws them', async () => {
  const { graph, rootId, pageId } = await sheetGraph()
  const ours = exportedPixels(ck, testRenderer(ck), graph, pageId, [rootId])
  const figma = decodePNG(ck, readFixtureBytes('figma-oracles/tilt.png'))
  expect(ours).toMatchObject(SHEET)
  expect(differing(ours.data, figma.data)).toBe(0)
})

test('the tiles a page is drawn in hold 3D transforms as one drawing of it does', async () => {
  const { graph, pageId } = await sheetGraph()
  const whole = testRenderer(ck, SHEET.width, SHEET.height)
  whole.renderSceneToCanvas(whole.surface.getCanvas(), graph, pageId)
  const tiled = testRenderer(ck, SHEET.width, SHEET.height)
  const { index } = RenderChunkIndex.build(graph, pageId)
  // The sheet is split, so its cells are recorded apart from the frame that holds them.
  expect(index.size()).toBeGreaterThan(1)
  for (const chunk of index.search({ minX: 0, minY: 0, maxX: 900, maxY: 820 })) {
    const { picture } = recordRenderChunk(tiled, graph, chunk)
    tiled.surface.getCanvas().drawPicture(picture)
    picture.delete()
  }
  const pixels = [whole, tiled].map((renderer) => surfacePixels(ck, renderer.surface).data)
  expect(differing(pixels[0], pixels[1])).toBe(0)
})
