import { expect, test } from 'bun:test'

import { FigmaAPI } from '@open-pencil/core/figma-api'
import { exportFigFile, parseFigFile } from '@open-pencil/core/io/formats/fig'
import { initCodec } from '@open-pencil/kiwi/fig/codec'
import { SceneGraph } from '@open-pencil/scene-graph'

test('a collection hidden from publishing and its plugin data are saved and read back', async () => {
  await initCodec()
  const graph = new SceneGraph()
  const api = new FigmaAPI(graph)
  const hidden = api.variables.createVariableCollection('Internal')
  hidden.hiddenFromPublishing = true
  hidden.setSharedPluginData('tokens', 'source', 'brand')
  hidden.setPluginData('token', 'own')
  api.variables.createVariableCollection('Public')

  const saved = await exportFigFile(graph)
  const read = new FigmaAPI(await parseFigFile(Uint8Array.from(saved).buffer))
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
