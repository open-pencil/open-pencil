import { describe, expect, test } from 'bun:test'

import { MAX_SAVED_LAYER_STATUSES } from '@open-pencil/cloud/contract'
import { SceneGraph } from '@open-pencil/scene-graph'
import { STATUS_WORKFLOW_PRESETS, writeStatusWorkflow } from '@open-pencil/scene-graph/statuses'

import { savedCloudStatuses } from '@/app/cloud/documents/layer-statuses'

function documentWith(layers: { name: string; status?: string }[]) {
  const graph = new SceneGraph()
  writeStatusWorkflow(graph, STATUS_WORKFLOW_PRESETS.review)
  const page = graph.getPages()[0].id
  const nodes = layers.map((layer) => graph.createNode('FRAME', page, layer))
  return { graph, nodes }
}

describe('the layer statuses a save to Cloud reports', () => {
  test('lists the layers with a status by the workflow’s names, leaving out the rest', () => {
    const { graph, nodes } = documentWith([
      { name: 'Card', status: 'approved' },
      { name: 'Plain' },
      { name: 'Stale', status: 'removed-state' }
    ])
    expect(savedCloudStatuses(graph)).toEqual([
      { id: nodes[0].id, name: 'Card', status: { id: 'approved', name: 'Approved' } }
    ])
  })

  test('reports an empty list for a document without statuses', () => {
    expect(savedCloudStatuses(documentWith([{ name: 'Plain' }]).graph)).toEqual([])
  })

  test('cuts a layer name to what Cloud keeps', () => {
    const { graph } = documentWith([{ name: 'x'.repeat(600), status: 'draft' }])
    expect(savedCloudStatuses(graph)?.[0]?.name).toHaveLength(500)
  })

  test('reports nothing, rather than part of the list, past the most Cloud takes', () => {
    const layers = Array.from({ length: MAX_SAVED_LAYER_STATUSES + 1 }, (_, index) => ({
      name: `Frame ${index}`,
      status: 'draft'
    }))
    expect(savedCloudStatuses(documentWith(layers).graph)).toBeUndefined()
    expect(savedCloudStatuses(documentWith(layers.slice(1)).graph)).toHaveLength(
      MAX_SAVED_LAYER_STATUSES
    )
  })
})
