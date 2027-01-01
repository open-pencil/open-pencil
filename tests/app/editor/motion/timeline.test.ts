import { expect, test } from 'bun:test'

import { SceneGraph } from '@open-pencil/scene-graph'

import { timelineFrameOf } from '@/app/editor/motion/timeline'

test('the timeline opens on the frame holding the selection, on the page or in a section', () => {
  const graph = new SceneGraph()
  const page = graph.getPages()[0].id
  const section = graph.createNode('SECTION', page)
  for (const parent of [page, section.id]) {
    const frame = graph.createNode('FRAME', parent)
    const box = graph.createNode('RECTANGLE', graph.createNode('FRAME', frame.id).id)
    expect(timelineFrameOf(graph, [box.id])).toBe(frame.id)
    expect(timelineFrameOf(graph, [frame.id])).toBe(frame.id)
  }
  expect(timelineFrameOf(graph, [section.id])).toBeNull()
})
