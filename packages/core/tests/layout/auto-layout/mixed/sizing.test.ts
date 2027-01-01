import { describe, expect, test } from 'bun:test'

import { autoFrame, rect } from '#core-tests/helpers/layout'

import { computeLayout } from '@open-pencil/core/layout'
import { SceneGraph } from '@open-pencil/scene-graph'
import { getNodeOrThrow } from '@open-pencil/test-support/assert'
import { firstPageId } from '@open-pencil/test-support/scene'

describe('mixed sizing', () => {
  test('fixed primary, hug counter (horizontal)', () => {
    const graph = new SceneGraph()
    const frame = autoFrame(graph, firstPageId(graph), {
      width: 400,
      height: 999,
      primaryAxisSizing: 'FIXED',
      counterAxisSizing: 'HUG'
    })
    rect(graph, frame.id, 50, 80)
    rect(graph, frame.id, 50, 120)

    computeLayout(graph, frame.id)

    const f = getNodeOrThrow(graph, frame.id)
    expect(f.width).toBe(400)
    expect(f.height).toBe(120)
  })

  test('hug primary, fixed counter (vertical)', () => {
    const graph = new SceneGraph()
    const frame = autoFrame(graph, firstPageId(graph), {
      layoutMode: 'VERTICAL',
      width: 200,
      height: 999,
      primaryAxisSizing: 'HUG',
      counterAxisSizing: 'FIXED',
      itemSpacing: 10
    })
    rect(graph, frame.id, 50, 40)
    rect(graph, frame.id, 80, 60)

    computeLayout(graph, frame.id)

    const f = getNodeOrThrow(graph, frame.id)
    expect(f.height).toBe(110)
    expect(f.width).toBe(200)
  })
})
