import { expect, test } from 'bun:test'

import { restoreBakedShaderEffects } from '#fig/document/shaders/effects'

import { SceneGraph, type Fill } from '@open-pencil/scene-graph'
import { OPEN_PENCIL_PLUGIN_DATA, withPluginData } from '@open-pencil/scene-graph/plugin-data'
import { createShaderEffect, withShaderPaints } from '@open-pencil/scene-graph/shaders'

/** A fill showing the frame stored under `image`. */
const frameFill = (image: string): Fill => ({
  type: 'IMAGE',
  imageHash: image,
  imageScaleMode: 'FILL',
  color: { r: 0, g: 0, b: 0, a: 1 },
  opacity: 1,
  visible: true
})

test('a frame standing in for a layer the file no longer holds stays, as Figma shows it', () => {
  const graph = new SceneGraph()
  const page = graph.getPages()[0].id
  const frame = graph.createNode('RECTANGLE', page, {
    name: 'Card',
    locked: true,
    fills: [frameFill('frame')],
    pluginData: withPluginData([], OPEN_PENCIL_PLUGIN_DATA.shaderFrame, true)
  })
  restoreBakedShaderEffects(graph, [frame])
  expect(graph.getNode(frame.id)?.name).toBe('Card')
})

test('a layer takes the opacity its frame was given in Figma', () => {
  const graph = new SceneGraph()
  const page = graph.getPages()[0].id
  const { effect, shader } = createShaderEffect({ components: [{ type: 'WaveDistortion' }] })
  const layer = graph.createNode('RECTANGLE', page, { name: 'Card', opacity: 0 })
  graph.updateNode(layer.id, {
    pluginData: withShaderPaints(
      layer,
      [],
      [{ ...shader, baked: { index: 0, visible: true, opacity: 0.8 } }],
      // The file holds the entry without the effect, which Figma has no form of.
      [effect]
    )
  })
  const frame = graph.createNode('RECTANGLE', page, {
    name: 'Card',
    locked: true,
    opacity: 0.4,
    fills: [frameFill(shader.image)],
    pluginData: withPluginData([], OPEN_PENCIL_PLUGIN_DATA.shaderFrame, true)
  })
  const nodes = [graph.getNode(layer.id), frame].flatMap((node) => (node ? [node] : []))
  restoreBakedShaderEffects(graph, nodes)
  expect(graph.getNode(layer.id)?.opacity).toBeCloseTo(0.4)
  expect(graph.getNode(frame.id)).toBeUndefined()
})
