import { beforeAll, expect, test } from 'bun:test'

import { bytesToHex } from '@noble/hashes/utils.js'

import { buildFigmaClipboardHTML, importClipboardNodes } from '@open-pencil/core/clipboard'
import { parseFigmaClipboard } from '@open-pencil/fig/clipboard'
import { initCodec } from '@open-pencil/kiwi/fig/codec'
import { SceneGraph } from '@open-pencil/scene-graph'
import {
  createShaderEffect,
  shaderOfEffect,
  withShaderPaints,
  type ShaderPreset
} from '@open-pencil/scene-graph/shaders'
import { expectDefined } from '@open-pencil/test-support/assert'

const PRESET: ShaderPreset = { components: [{ type: 'WaveDistortion' }] }
const PNG = new Uint8Array([137, 80, 78, 71, 13, 10, 26, 10, 7])

beforeAll(initCodec)

/** A card drawn through a Shader effect whose frame was drawn. */
function card() {
  const graph = new SceneGraph()
  const page = graph.getPages()[0].id
  const { effect, shader } = createShaderEffect(PRESET)
  graph.images.set(shader.image, PNG)
  const node = graph.createNode('RECTANGLE', page, {
    name: 'Card',
    width: 120,
    height: 80,
    opacity: 0.8,
    effects: [effect]
  })
  graph.updateNode(node.id, { pluginData: withShaderPaints(node, [], [shader], [effect]) })
  return { graph, node: expectDefined(graph.getNode(node.id)) }
}

async function copied() {
  const { graph, node } = card()
  return expectDefined(
    await parseFigmaClipboard(expectDefined(await buildFigmaClipboardHTML([node], graph)))
  )
}

test('copying a layer with a Shader effect gives Figma its frame over the transparent layer', async () => {
  const { nodes } = await copied()
  const cards = nodes.filter((record) => record.name === 'Card')
  const layer = expectDefined(cards.find((record) => !record.locked))
  const frame = expectDefined(cards.find((record) => record.locked))
  expect(layer.opacity).toBe(0)
  expect(frame.opacity).toBeCloseTo(0.8)
  expect(frame.fillPaints?.map((paint) => paint.type)).toEqual(['IMAGE'])
})

test('pasting a copied Shader effect puts the effect back and drops its frame', async () => {
  const parsed = await copied()
  const frame = expectDefined(parsed.nodes.find((record) => record.locked))
  const hash = expectDefined(frame.fillPaints?.[0]?.image?.hash)
  const graph = new SceneGraph()
  const ids = importClipboardNodes(parsed.nodes, graph, graph.getPages()[0].id, 0, 0, parsed.blobs)
  const pasted = ids.map((id) => expectDefined(graph.getNode(id)))
  expect(pasted.map((node) => node.name)).toEqual(['Card'])
  const [node] = pasted
  expect(node.opacity).toBeCloseTo(0.8)
  expect(node.effects.map((effect) => effect.type)).toEqual(['SHADER'])
  const shader = expectDefined(shaderOfEffect(node, node.effects[0]))
  expect(shader.preset).toEqual(PRESET)
  expect(shader.baked).toBeUndefined()
  // A paste fetches its images by name, as it does a pasted image fill's.
  expect(shader.image).toBe(typeof hash === 'string' ? hash : bytesToHex(hash))
})
