import { describe, expect, test } from 'bun:test'

import { SceneGraph } from '@open-pencil/scene-graph'
import {
  layersShowingStatus,
  STATUS_WORKFLOW_PRESETS,
  writeStatusWorkflow
} from '@open-pencil/scene-graph/statuses'

function shown(graph: SceneGraph) {
  return layersShowingStatus(graph).map(({ node, state }) => [node.name, state.id, state.name])
}

describe('layers showing a status', () => {
  test("lists each layer with its own status and the workflow's name for it", () => {
    const graph = new SceneGraph()
    writeStatusWorkflow(graph, STATUS_WORKFLOW_PRESETS.review)
    const page = graph.getPages()[0].id
    graph.createNode('FRAME', page, { name: 'Card', status: 'approved' })
    graph.createNode('FRAME', page, { name: 'Plain' })
    const section = graph.createNode('SECTION', page, { name: 'Flows' })
    graph.createNode('INSTANCE', section.id, { name: 'Button', status: 'ready-for-dev' })
    expect(shown(graph)).toEqual([
      ['Card', 'approved', 'Approved'],
      ['Button', 'ready-for-dev', 'Ready for dev']
    ])
  })

  test('leaves out a status naming no state of the workflow', () => {
    const graph = new SceneGraph()
    writeStatusWorkflow(graph, STATUS_WORKFLOW_PRESETS.simple)
    const page = graph.getPages()[0].id
    graph.createNode('FRAME', page, { name: 'Gone', status: 'in-review' })
    graph.createNode('FRAME', page, { name: 'Done', status: 'completed' })
    expect(shown(graph)).toEqual([['Done', 'completed', 'Done']])
  })

  test('leaves out a status its place hides, and never gives a layer its section’s', () => {
    const graph = new SceneGraph()
    const page = graph.getPages()[0].id
    const section = graph.createNode('SECTION', page, { name: 'Flows', status: 'completed' })
    graph.createNode('FRAME', section.id, { name: 'Hidden', status: 'ready-for-dev' })
    graph.createNode('FRAME', section.id, { name: 'Inside' })
    const frame = graph.createNode('FRAME', page, { name: 'Outer' })
    graph.createNode('FRAME', frame.id, { name: 'Nested', status: 'ready-for-dev' })
    expect(shown(graph)).toEqual([['Flows', 'completed', 'Completed']])
  })
})
