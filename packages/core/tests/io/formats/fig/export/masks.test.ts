import { describe, expect, test } from 'bun:test'

import { SceneGraph } from '@open-pencil/scene-graph'
import { layerRecords } from '@open-pencil/test-support/fig/export'

describe('Figma mask export', () => {
  test('exports schema mask fields', () => {
    const graph = new SceneGraph()
    const page = graph.getPages()[0]
    const mask = graph.createNode('RECTANGLE', page.id, {
      isMask: true,
      maskType: 'LUMINANCE',
      maskIsOutline: true
    })

    const changes = layerRecords(graph, mask)

    expect(changes[0].mask).toBe(true)
    expect(changes[0].maskType).toBe('LUMINANCE')
    expect(changes[0].maskIsOutline).toBe(true)
  })
})
