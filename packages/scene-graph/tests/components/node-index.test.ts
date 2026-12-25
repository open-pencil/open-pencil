import { describe, expect, test } from 'bun:test'

import { SceneGraph } from '@open-pencil/scene-graph'
import { captureGraphCheckpoint } from '@open-pencil/scene-graph/checkpoint'

function listed(graph: SceneGraph): string[] {
  return graph.getComponentNodes().map((node) => node.id)
}

function file() {
  const graph = new SceneGraph()
  const page = graph.getPages()[0]
  const frame = graph.createNode('FRAME', page.id)
  const component = graph.createNode('COMPONENT', page.id)
  return { graph, page, frame, component }
}

describe('component nodes', () => {
  test('follow components and sets as they are created and deleted', () => {
    const { graph, page, component } = file()
    expect(listed(graph)).toEqual([component.id])

    const set = graph.createNode('COMPONENT_SET', page.id)
    graph.createNode('RECTANGLE', page.id)
    expect(listed(graph)).toEqual([component.id, set.id])

    graph.deleteNode(component.id)
    expect(listed(graph)).toEqual([set.id])
  })

  test('follow a layer that becomes a component and stops being one', () => {
    const { graph, frame, component } = file()
    expect(listed(graph)).toEqual([component.id])

    graph.updateNode(frame.id, { type: 'COMPONENT' })
    expect(listed(graph)).toEqual([component.id, frame.id])

    graph.updateNode(frame.id, { type: 'FRAME' })
    expect(listed(graph)).toEqual([component.id])
  })

  test('follow a renamed component', () => {
    const { graph, component } = file()
    expect(listed(graph)).toEqual([component.id])
    graph.renameNodes(new Map([[component.id, 'renamed']]))
    expect(listed(graph)).toEqual(['renamed'])
  })

  test('come back when a failed edit is rolled back, also when first listed during it', () => {
    const { graph, frame, component } = file()
    const checkpoint = captureGraphCheckpoint(graph)
    graph.updateNode(component.id, { type: 'FRAME' })
    graph.updateNode(frame.id, { type: 'COMPONENT' })
    expect(listed(graph)).toEqual([frame.id])

    checkpoint.restore()
    expect(listed(graph)).toEqual([component.id])
  })
})
