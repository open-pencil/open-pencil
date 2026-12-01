import { expect, test } from 'bun:test'

import { restoreBakedShaderEffects } from '#fig/document/shaders/effects'

import { SceneGraph } from '@open-pencil/scene-graph'
import { OPEN_PENCIL_PLUGIN_DATA, withPluginData } from '@open-pencil/scene-graph/plugin-data'

test('a frame standing in for a layer the file no longer holds stays, as Figma shows it', () => {
  const graph = new SceneGraph()
  const page = graph.getPages()[0].id
  const frame = graph.createNode('RECTANGLE', page, {
    name: 'Card',
    locked: true,
    fills: [
      {
        type: 'IMAGE',
        imageHash: 'frame',
        imageScaleMode: 'FILL',
        color: { r: 0, g: 0, b: 0, a: 1 },
        opacity: 1,
        visible: true
      }
    ],
    pluginData: withPluginData([], OPEN_PENCIL_PLUGIN_DATA.shaderFrame, true)
  })
  restoreBakedShaderEffects(graph, [frame])
  expect(graph.getNode(frame.id)?.name).toBe('Card')
})
