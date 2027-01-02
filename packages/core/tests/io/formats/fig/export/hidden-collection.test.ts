import { expect, test } from 'bun:test'

import { FigmaAPI } from '@open-pencil/core/figma-api'
import { initCodec } from '@open-pencil/kiwi/fig/codec'
import { SceneGraph } from '@open-pencil/scene-graph'
import { reopenFig } from '@open-pencil/test-support/fig/fixtures'

test('a collection hidden from publishing and its plugin data are saved and read back', async () => {
  await initCodec()
  const graph = new SceneGraph()
  const api = new FigmaAPI(graph)
  const hidden = api.variables.createVariableCollection('Internal')
  hidden.hiddenFromPublishing = true
  hidden.setSharedPluginData('tokens', 'source', 'brand')
  hidden.setPluginData('token', 'own')
  api.variables.createVariableCollection('Public')

  const read = new FigmaAPI(await reopenFig(graph))
  expect(
    read.variables
      .getLocalVariableCollections()
      .map((collection) => [
        collection.name,
        collection.hiddenFromPublishing,
        collection.getSharedPluginData('tokens', 'source'),
        collection.getPluginData('token')
      ])
  ).toEqual([
    ['Internal', true, 'brand', 'own'],
    ['Public', false, '', '']
  ])
})
