import { expect, test } from 'bun:test'

import { createDefaultEditorState } from '@open-pencil/core'
import { SceneGraph } from '@open-pencil/scene-graph'
import { animatedLayersAt } from '@open-pencil/scene-graph/motion'

import { previewMoments, previewPage } from '#core/editor/views/preview'
import { motionAtMoments } from '#core/geometry/motion'

test('preview reuses the page index but samples each moment and refreshes on edits and navigation', () => {
  const graph = new SceneGraph()
  const page = graph.getPages()[0]
  const other = graph.createNode('CANVAS', graph.rootId)
  const frame = graph.createNode('FRAME', page.id)
  const state = createDefaultEditorState(page.id)
  const empty = previewPage(graph, state)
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
  state.sceneVersion++
  const index = previewPage(graph, state)
  expect(index.frames).toHaveLength(1)
  expect(previewPage(graph, state)).toBe(index)
  const motion = { startedAt: 0, pausedAt: null, started: true }
  const frames = index.frames.map((frame) => ({ ...frame, motion }))
  for (const time of [0.2, 0.8]) {
    expect(motionAtMoments(graph, previewMoments(graph, frames, time))).toEqual(
      animatedLayersAt(graph, frame.id, time)
    )
  }
  state.currentPageId = other.id
  expect(previewPage(graph, state).frames).toHaveLength(0)
})

test('preview indexes stay separate when two editors share a graph and version number', () => {
  const graph = new SceneGraph()
  const page = graph.getPages()[0]
  const first = createDefaultEditorState(page.id)
  const second = createDefaultEditorState(page.id)
  const frame = graph.createNode('FRAME', page.id)
  first.sceneVersion++
  expect(previewPage(graph, first).frames).toHaveLength(0)

  graph.updateNode(frame.id, { motionPresets: [{ kind: 'rotation', settings: {}, offset: 0 }] })
  first.sceneVersion++
  second.sceneVersion++
  const updated = previewPage(graph, second)
  expect(updated.frames).toEqual([{ frameId: frame.id, layerIds: [frame.id] }])
  expect(previewPage(graph, second)).toBe(updated)
})

test('preview leaves out a frame whose only track has no keyframes', () => {
  const graph = new SceneGraph()
  const page = graph.getPages()[0]
  const frame = graph.createNode('FRAME', page.id)
  graph.createNode('RECTANGLE', frame.id, {
    keyframeTracks: { opacity: { operation: 'SET', keyframes: [] } }
  })
  expect(previewPage(graph, createDefaultEditorState(page.id)).frames).toHaveLength(0)
})
