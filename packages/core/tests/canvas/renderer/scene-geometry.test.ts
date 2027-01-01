import { expect, test } from 'bun:test'

import { testRenderer } from '#core-tests/canvas/helpers'

import { getCanvasKit } from '@open-pencil/core/canvaskit'
import { SceneGraph } from '@open-pencil/scene-graph'

const ck = await getCanvasKit()
const renderer = testRenderer(ck, 8, 8)

test('one scene geometry serves a frame and the next frame starts afresh', () => {
  const graph = new SceneGraph()
  const geometry = renderer.sceneGeometry(graph, null)
  expect(renderer.sceneGeometry(graph, null)).toBe(geometry)
  expect(renderer.sceneGeometry(new SceneGraph(), null)).not.toBe(geometry)
  renderer.frameGeometry = null
  expect(renderer.sceneGeometry(graph, null)).not.toBe(geometry)
})
