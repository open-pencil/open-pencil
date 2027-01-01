import { describe, expect, test } from 'bun:test'

import { rect } from '#core-tests/helpers/layout'

import { computeLayout } from '@open-pencil/core/layout'
import { SceneGraph } from '@open-pencil/scene-graph'
import { getNodeOrThrow } from '@open-pencil/test-support/assert'
import { firstPageId } from '@open-pencil/test-support/scene'

describe('layout mode NONE', () => {
  test('computeLayout does nothing for NONE layout', () => {
    const graph = new SceneGraph()
    const frame = graph.createNode('FRAME', firstPageId(graph), {
      name: 'Plain',
      layoutMode: 'NONE',
      width: 400,
      height: 200
    })
    const child = rect(graph, frame.id, 50, 50, { x: 100, y: 100 })

    computeLayout(graph, frame.id)

    const c = getNodeOrThrow(graph, child.id)
    expect(c.x).toBe(100)
    expect(c.y).toBe(100)
  })
})
