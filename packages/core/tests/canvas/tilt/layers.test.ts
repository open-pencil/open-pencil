import { expect, test } from 'bun:test'

import { testRenderer } from '#core-tests/canvas/helpers'
import { exportedPixels } from '#core-tests/helpers/pixels'

import { getCanvasKit } from '@open-pencil/core/canvaskit'
import { absoluteRenderBounds } from '@open-pencil/core/geometry'
import { SceneGraph } from '@open-pencil/scene-graph'
import type { FixedOrderTransform3d } from '@open-pencil/scene-graph/transform3d'
import { solid } from '@open-pencil/test-support/paints'

import { RenderChunkIndex } from '#core/canvas/renderer/chunks'

const ck = await getCanvasKit()

const turned = (turn: Partial<FixedOrderTransform3d>): FixedOrderTransform3d => ({
  type: 'FIXED_ORDER',
  translateZ: 0,
  rotateX: 0,
  rotateY: 0,
  rotateZ: 0,
  backfaceVisible: true,
  visible: true,
  ...turn
})

/** A card turned 50° in a frame seen from 500 px, with a dot near its right edge. */
function tiltedCard(turn: Partial<FixedOrderTransform3d> = { rotateY: 50 }) {
  const graph = new SceneGraph()
  const pageId = graph.getPages()[0].id
  const scene = graph.createNode('FRAME', pageId, {
    width: 400,
    height: 300,
    clipsContent: false,
    scene3d: { perspective: 500, perspectiveOrigin: null, preserve3d: false, visible: true }
  })
  const card = graph.createNode('FRAME', scene.id, {
    x: 100,
    y: 90,
    width: 200,
    height: 120,
    clipsContent: false,
    fills: [solid(0.8, 0.8, 0.8)],
    transform3d: turned(turn)
  })
  const dot = graph.createNode('RECTANGLE', card.id, {
    x: 150,
    y: 70,
    width: 40,
    height: 40,
    fills: [solid(1, 0, 0)]
  })
  return { graph, pageId, scene, card, dot }
}

// Sizes of the PNGs Figma exports from the same layers (desktop, live).
test('exporting a tilted layer, or one inside it, covers what it draws', () => {
  const { graph, pageId, card, dot } = tiltedCard()
  const exported = (id: string) => exportedPixels(ck, testRenderer(ck), graph, pageId, [id])
  expect(exported(card.id)).toMatchObject({ width: 132, height: 142 })
  const dotPixels = exported(dot.id)
  expect(dotPixels).toMatchObject({ width: 21, height: 38 })
  expect(dotPixels.at(10, 19)).toEqual([255, 0, 0, 255])
})

test("a layer's render bounds leave its 3D transform out, as Figma's do", () => {
  const { graph, card } = tiltedCard()
  expect(absoluteRenderBounds(graph, card)).toEqual({ minX: 100, minY: 90, maxX: 300, maxY: 210 })
})

test('a layer behind the viewer keeps its tiles, so it draws again once it comes back', () => {
  const { graph, pageId, scene, card } = tiltedCard({ translateZ: 600 })
  // Enough layers for the frame to be split, and the card recorded apart from it.
  for (let i = 0; i < 40; i++) graph.createNode('RECTANGLE', scene.id, { width: 5, height: 5 })
  const { index } = RenderChunkIndex.build(graph, pageId)
  const middle = { minX: 190, minY: 140, maxX: 210, maxY: 160 }
  const drawnThere = () => index.search(middle).map((chunk) => chunk.nodeId)
  expect(drawnThere()).toEqual([scene.id])
  graph.updateNode(card.id, { transform3d: turned({}) })
  index.updateNode(graph, card.id)
  expect(drawnThere()).toEqual([scene.id, card.id])
})
