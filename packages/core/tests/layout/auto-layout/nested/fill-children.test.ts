import { describe, expect, test } from 'bun:test'

import { autoFrame, rect } from '#core-tests/helpers/layout'

import { computeLayout } from '@open-pencil/core/layout'
import { SceneGraph } from '@open-pencil/scene-graph'
import { getNodeOrThrow } from '@open-pencil/test-support/assert'
import { firstPageId } from '@open-pencil/test-support/scene'

describe('nested auto layout with fill children', () => {
  test('child frame with FILL sizing expands in parent', () => {
    const graph = new SceneGraph()
    const outer = autoFrame(graph, firstPageId(graph), {
      width: 400,
      height: 200,
      itemSpacing: 10
    })
    rect(graph, outer.id, 100, 50)
    const inner = autoFrame(graph, outer.id, {
      primaryAxisSizing: 'FIXED',
      counterAxisSizing: 'FIXED',
      width: 50,
      height: 50,
      layoutGrow: 1
    })
    rect(graph, inner.id, 30, 30)

    computeLayout(graph, outer.id)

    const innerNode = getNodeOrThrow(graph, inner.id)
    // 400 - 100 - 10 = 290
    expect(innerNode.width).toBe(290)
  })
})
