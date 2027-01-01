import { beforeAll, describe, expect, test } from 'bun:test'

import { initCodec } from '@open-pencil/kiwi/fig/codec'
import { SceneGraph } from '@open-pencil/scene-graph'
import { reopenFig } from '@open-pencil/test-support/fig/fixtures'

describe('roundtrip: document color profile', () => {
  beforeAll(async () => {
    await initCodec()
  })

  for (const space of ['display-p3', 'srgb'] as const) {
    test(`a ${space} document opens in the profile it was saved in`, async () => {
      const graph = new SceneGraph()
      graph.documentColorSpace = space
      const reImported = await reopenFig(graph)
      expect(reImported.documentColorSpace).toBe(space)
    })
  }
})
