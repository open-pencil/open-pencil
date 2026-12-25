import { beforeAll, describe, expect, setDefaultTimeout, test } from 'bun:test'

import { initCodec } from '@open-pencil/kiwi/fig/codec'
import { SceneGraph } from '@open-pencil/scene-graph'
import { reopenFig } from '@open-pencil/test-support/fig/fixtures'
import { collectAllNodes } from '@open-pencil/test-support/traversal'

setDefaultTimeout(60_000)

describe('roundtrip: GROUP survives export → re-import', () => {
  beforeAll(async () => {
    await initCodec()
  })

  test('a GROUP exported to .fig re-imports as a GROUP', async () => {
    const graph = new SceneGraph()
    const page = graph.getPages()[0]
    const group = graph.createNode('GROUP', page.id, {
      name: 'My Group',
      x: 0,
      y: 0,
      width: 100,
      height: 100
    })
    graph.createNode('RECTANGLE', group.id, {
      name: 'child',
      x: 0,
      y: 0,
      width: 50,
      height: 50
    })

    const reImported = await reopenFig(graph)
    const nodes = collectAllNodes(reImported)

    const roundTripped = nodes.find((n) => n.name === 'My Group')
    expect(roundTripped?.type).toBe('GROUP')
  })
})
