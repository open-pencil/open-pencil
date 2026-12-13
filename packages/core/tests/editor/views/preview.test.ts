import { expect, test } from 'bun:test'

import { SceneGraph } from '@open-pencil/scene-graph'
import { animatedLayersAt } from '@open-pencil/scene-graph/motion'

import { previewMotionAt, previewPage } from '#core/editor/views/preview'

test('preview reuses the page index but samples each moment and refreshes on edits and navigation', () => {
  const graph = new SceneGraph()
  const page = graph.getPages()[0]
  const other = graph.createNode('CANVAS', graph.rootId)
  const frame = graph.createNode('FRAME', page.id)
  const empty = previewPage(graph, page.id, 0)
  expect(empty.frames).toHaveLength(0)
  graph.createNode('RECTANGLE', frame.id, {
    keyframeTracks: {
      opacity: {
        operation: 'SET',
        keyframes: [
          { time: 0, value: { type: 'FLOAT', value: 0 }, easing: { easing: 'LINEAR' } },
          { time: 1, value: { type: 'FLOAT', value: 1 }, easing: { easing: 'LINEAR' } }
        ]
      }
    }
  })
  const index = previewPage(graph, page.id, 1)
  expect(index.frames).toHaveLength(1)
  expect(previewPage(graph, page.id, 1)).toBe(index)
  const motion = { startedAt: 0, pausedAt: null, started: true }
  for (const time of [0.2, 0.8]) {
    expect(previewMotionAt(graph, index.frames, motion, time)).toEqual(
      animatedLayersAt(graph, frame.id, time)
    )
  }
  expect(previewPage(graph, other.id, 1).frames).toHaveLength(0)
})
