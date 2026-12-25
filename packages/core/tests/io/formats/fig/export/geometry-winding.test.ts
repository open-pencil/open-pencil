import { expect, test } from 'bun:test'

import { resolveGeometryPaths } from '@open-pencil/fig/node-change'
import { initCodec } from '@open-pencil/kiwi/fig/codec'
import { SceneGraph } from '@open-pencil/scene-graph'
import { reopenFig } from '@open-pencil/test-support/fig/fixtures'

test('decodes Kiwi ODD geometry as scene even-odd', () => {
  const paths = resolveGeometryPaths(
    [{ windingRule: 'ODD', commandsBlob: 0 }],
    [new Uint8Array([0])]
  )
  expect(paths[0].windingRule).toBe('EVENODD')
})

test('encodes scene even-odd geometry using the Kiwi enum', async () => {
  await initCodec()
  const graph = new SceneGraph()
  graph.createNode('VECTOR', graph.getPages()[0].id, {
    fillGeometry: [{ windingRule: 'EVENODD', commandsBlob: new Uint8Array([0]) }],
    strokeGeometry: [{ windingRule: 'NONZERO', commandsBlob: new Uint8Array([0]) }]
  })
  const restored = await reopenFig(graph)
  const vector = [...restored.getAllNodes()].find((node) => node.type === 'VECTOR')
  expect(vector?.fillGeometry[0]?.windingRule).toBe('EVENODD')
  expect(vector?.strokeGeometry[0]?.windingRule).toBe('NONZERO')
})
