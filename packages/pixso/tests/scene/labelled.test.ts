import { expect, test } from 'bun:test'

import { repeatsFieldGeometry } from '#pixso/scene/labelled/geometry.ts'

import { SceneGraph } from '@open-pencil/scene-graph'
import { GeometryCommand as G } from '@open-pencil/scene-graph/geometry'

test('requires a field cache contour to match the actual preview bytes', () => {
  const graph = new SceneGraph()
  const page = graph.addPage('Fields')
  const commandsBlob = Uint8Array.of(G.MOVE, 0, 0, 0, 0, 0, 0, 0, 0, G.CLOSE)
  const target = graph.createNode('VECTOR', page.id, {
    fillGeometry: [{ commandsBlob, windingRule: 'NONZERO' }]
  })
  const fillGeometry = [{ blobIndex: 0, windingRule: 'NONZERO' }]
  expect(
    repeatsFieldGeometry(
      [{ bytes: commandsBlob.slice() }],
      { fillGeometry },
      target,
      'fillGeometry'
    )
  ).toBe(true)
  const other = commandsBlob.slice()
  new DataView(other.buffer).setFloat32(1, 1, true)
  expect(repeatsFieldGeometry([{ bytes: other }], { fillGeometry }, target, 'fillGeometry')).toBe(
    false
  )
})
