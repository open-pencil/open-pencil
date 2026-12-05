import { expect, test } from 'bun:test'

import { FigmaAPI } from '@open-pencil/core/figma-api'
import { SceneGraph, type Effect } from '@open-pencil/scene-graph'
import { expectDefined } from '@open-pencil/test-support/assert'

const BLUR: Effect = {
  type: 'LAYER_BLUR',
  color: { r: 0, g: 0, b: 0, a: 0 },
  offset: { x: 0, y: 0 },
  radius: 4,
  spread: 0,
  visible: true
}

test('a layer takes an effect style’s variables at their effects’ places, past a Shader effect', async () => {
  const graph = new SceneGraph()
  const api = new FigmaAPI(graph)
  const collection = api.variables.createVariableCollection('Tokens')
  const blur = api.variables.createVariable('blur', collection, 'FLOAT')
  blur.setValueForMode(collection.defaultModeId, 12)
  const style = api.createEffectStyle()
  const node = expectDefined(graph.getSharedStyleNode(style.id, 'EFFECT'))
  // A Shader effect whose shader the document no longer holds reads as nothing.
  const shader: Effect = { ...BLUR, type: 'SHADER', shader: { image: 'gone' } }
  graph.updateNode(node.id, { effects: [shader, BLUR] })
  graph.bindVariable(node.id, 'effects/1/radius', blur.id)

  const rect = api.createRectangle()
  await rect.setEffectStyleIdAsync(style.id)
  const layer = expectDefined(graph.getNode(rect.id))
  expect(layer.boundVariables['effects/1/radius']).toBe(blur.id)
  expect(layer.boundVariables['effects/0/radius']).toBeUndefined()
})
