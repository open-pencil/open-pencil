import { beforeAll, expect, setDefaultTimeout, test } from 'bun:test'

import { exportFigFile, parseFigFile } from '@open-pencil/core/io/formats/fig'
import { parseFigBuffer } from '@open-pencil/fig'
import { initCodec } from '@open-pencil/kiwi/fig/codec'
import { SceneGraph, type Effect } from '@open-pencil/scene-graph'
import { createSticky } from '@open-pencil/scene-graph/generated'
import { OPEN_PENCIL_PLUGIN_ID } from '@open-pencil/scene-graph/plugin-data'
import {
  createShaderEffect,
  shaderOfEffect,
  withShaderPaints,
  type ShaderPreset
} from '@open-pencil/scene-graph/shaders'
import { expectDefined } from '@open-pencil/test-support/assert'
import { collectAllNodes } from '@open-pencil/test-support/fig/traversal'

setDefaultTimeout(60_000)

const PRESET: ShaderPreset = { components: [{ type: 'WaveDistortion' }] }
const PNG = new Uint8Array([137, 80, 78, 71, 13, 10, 26, 10, 7])
const SHADOW: Effect = {
  type: 'DROP_SHADOW',
  color: { r: 0, g: 0, b: 0, a: 0.25 },
  offset: { x: 0, y: 4 },
  radius: 4,
  spread: 0,
  visible: true
}

beforeAll(initCodec)

/** A card drawn through a Shader effect between a shadow and an inner shadow, its frame drawn. */
function card(frameDrawn = true) {
  const graph = new SceneGraph()
  const page = graph.getPages()[0].id
  const parent = graph.createNode('FRAME', page, {
    name: 'Stack',
    width: 200,
    height: 200,
    layoutMode: 'VERTICAL'
  })
  const { effect, shader } = createShaderEffect(PRESET)
  if (frameDrawn) graph.images.set(shader.image, PNG)
  const effects = [SHADOW, effect, { ...SHADOW, type: 'INNER_SHADOW' as const }]
  const node = graph.createNode('RECTANGLE', parent.id, {
    name: 'Card',
    width: 120,
    height: 80,
    opacity: 0.8,
    effects
  })
  graph.updateNode(node.id, { pluginData: withShaderPaints(node, [], [shader], effects) })
  graph.createNode('RECTANGLE', parent.id, { name: 'Below', width: 10, height: 10 })
  return graph
}

test('a .fig shows Figma a Shader effect as its frame over the layer, which keeps its place', async () => {
  const { nodeChanges } = parseFigBuffer((await exportFigFile(card())).slice().buffer)
  const layer = expectDefined(
    nodeChanges.find((record) => record.name === 'Card' && !record.locked)
  )
  const frame = expectDefined(nodeChanges.find((record) => record.name === 'Card' && record.locked))
  const below = expectDefined(nodeChanges.find((record) => record.name === 'Below'))
  expect(layer.opacity).toBe(0)
  expect(layer.effects?.map((effect) => effect.type)).toEqual(['DROP_SHADOW', 'INNER_SHADOW'])
  expect(frame.opacity).toBeCloseTo(0.8)
  expect(frame).toMatchObject({
    type: 'RECTANGLE',
    stackPositioning: 'ABSOLUTE',
    size: layer.size,
    transform: layer.transform,
    parentIndex: { guid: layer.parentIndex?.guid }
  })
  expect(frame.fillPaints?.map((paint) => paint.type)).toEqual(['IMAGE'])
  expect(frame.effects?.map((effect) => effect.type)).toEqual(['DROP_SHADOW'])
  expect(frame.pluginData?.some((entry) => entry.pluginID === OPEN_PENCIL_PLUGIN_ID)).toBe(true)
  // Just above the layer, and below the next one.
  const position = (record: typeof layer) => record.parentIndex?.position ?? ''
  expect(position(layer) < position(frame) && position(frame) < position(below)).toBe(true)
})

test('reading the .fig back puts the Shader effect back and drops the frame standing in', async () => {
  const read = await parseFigFile((await exportFigFile(card())).slice().buffer)
  const cards = collectAllNodes(read).filter((node) => node.name === 'Card')
  expect(cards).toHaveLength(1)
  const [node] = cards
  expect(node.opacity).toBeCloseTo(0.8)
  expect(node.effects.map((effect) => effect.type)).toEqual([
    'DROP_SHADOW',
    'SHADER',
    'INNER_SHADOW'
  ])
  const shader = expectDefined(shaderOfEffect(node, node.effects[1]))
  expect(shader.preset).toEqual(PRESET)
  expect(shader.baked).toBeUndefined()
  expect(read.images.get(shader.image)).toEqual(PNG)
})

test('a Shader effect whose frame was never drawn still comes back from a .fig', async () => {
  const bytes = await exportFigFile(card(false))
  const { nodeChanges } = parseFigBuffer(bytes.slice().buffer)
  expect(nodeChanges.filter((record) => record.name === 'Card')).toHaveLength(1)
  const read = await parseFigFile(bytes.slice().buffer)
  const node = expectDefined(collectAllNodes(read).find((candidate) => candidate.name === 'Card'))
  expect(node.opacity).toBeCloseTo(0.8)
  expect(node.effects.map((effect) => effect.type)).toEqual([
    'DROP_SHADOW',
    'SHADER',
    'INNER_SHADOW'
  ])
})

test('a sticky drawn through a Shader effect is written transparent under its frame', async () => {
  const graph = new SceneGraph()
  const sticky = createSticky(graph, graph.getPages()[0].id, { text: 'Note' })
  const { effect, shader } = createShaderEffect(PRESET)
  graph.images.set(shader.image, PNG)
  const effects = [...sticky.effects, effect]
  graph.updateNode(sticky.id, {
    effects,
    pluginData: withShaderPaints(sticky, [], [shader], effects)
  })
  const { nodeChanges } = parseFigBuffer((await exportFigFile(graph)).slice().buffer)
  const layer = expectDefined(nodeChanges.find((record) => record.type === 'STICKY'))
  const frame = expectDefined(
    nodeChanges.find((record) => record.locked && record.name === layer.name)
  )
  expect(layer.opacity).toBe(0)
  expect(frame.opacity).toBe(1)
})

test('the frame keeps the glass the canvas draws behind it', async () => {
  const graph = card()
  const node = expectDefined([...graph.getAllNodes()].find((found) => found.name === 'Card'))
  graph.updateNode(node.id, { effects: [...node.effects, { ...SHADOW, type: 'GLASS' }] })
  const { nodeChanges } = parseFigBuffer((await exportFigFile(graph)).slice().buffer)
  const frame = expectDefined(nodeChanges.find((record) => record.name === 'Card' && record.locked))
  expect(frame.effects?.map((effect) => effect.type)).toEqual(['DROP_SHADOW', 'GLASS'])
})

/** The card, its opacity and its inner shadow's radius bound to variables. */
function boundCard() {
  const graph = card()
  const collection = graph.createCollection('Tokens')
  const fade = graph.createVariable('Fade', 'FLOAT', collection.id, 50)
  const blur = graph.createVariable('Blur', 'FLOAT', collection.id, 4)
  const node = expectDefined([...graph.getAllNodes()].find((found) => found.name === 'Card'))
  graph.bindVariable(node.id, 'opacity', fade.id)
  graph.bindVariable(node.id, 'effects/2/radius', blur.id)
  return graph
}

test('a .fig gives Figma the opacity variable on the frame, the layer staying transparent', async () => {
  const { nodeChanges } = parseFigBuffer((await exportFigFile(boundCard())).slice().buffer)
  const fields = (locked: boolean) => {
    const record = expectDefined(
      nodeChanges.find((found) => found.name === 'Card' && Boolean(found.locked) === locked)
    )
    return [
      ...(record.variableConsumptionMap?.entries ?? []),
      ...(record.parameterConsumptionMap?.entries ?? [])
    ].map((entry) => entry.variableField)
  }
  expect(fields(true)).toContain('OPACITY')
  expect(fields(false)).not.toContain('OPACITY')
})

test('the frame taking the opacity variable resolves it in the mode the layer sets', async () => {
  const graph = boundCard()
  const collection = expectDefined([...graph.variableCollections.values()][0])
  const dim = expectDefined(graph.createMode(collection.id, 'Dim'))
  const node = expectDefined([...graph.getAllNodes()].find((found) => found.name === 'Card'))
  graph.updateNode(node.id, { variableModes: { [collection.id]: dim } })
  const { nodeChanges } = parseFigBuffer((await exportFigFile(graph)).slice().buffer)
  const record = (locked: boolean) =>
    expectDefined(
      nodeChanges.find((found) => found.name === 'Card' && Boolean(found.locked) === locked)
    )
  expect(record(false).variableModeBySetMap).toBeDefined()
  expect(record(true).variableModeBySetMap).toEqual(record(false).variableModeBySetMap)
})

test('reading the .fig back keeps the variables of the layer’s opacity and later effects', async () => {
  const read = await parseFigFile((await exportFigFile(boundCard())).slice().buffer)
  const node = expectDefined(collectAllNodes(read).find((found) => found.name === 'Card'))
  const named = (field: string) => read.variables.get(node.boundVariables[field] ?? '')?.name
  expect(node.effects.map((effect) => effect.type)).toEqual([
    'DROP_SHADOW',
    'SHADER',
    'INNER_SHADOW'
  ])
  expect(named('effects/2/radius')).toBe('Blur')
  expect(node.boundVariables['effects/1/radius']).toBeUndefined()
  expect(named('opacity')).toBe('Fade')
  expect(node.opacity).toBeCloseTo(0.5)
})

test('a layer with two Shader effects shows Figma one frame, and reads back with both', async () => {
  const graph = new SceneGraph()
  const page = graph.getPages()[0].id
  const first = createShaderEffect(PRESET)
  const second = createShaderEffect({ components: [{ type: 'Twirl' }] })
  // The last one's frame holds what both draw.
  graph.images.set(second.shader.image, PNG)
  const effects = [first.effect, SHADOW, second.effect]
  const node = graph.createNode('RECTANGLE', page, {
    name: 'Card',
    width: 120,
    height: 80,
    effects
  })
  graph.updateNode(node.id, {
    pluginData: withShaderPaints(node, [], [first.shader, second.shader], effects)
  })

  const bytes = await exportFigFile(graph)
  const frames = parseFigBuffer(bytes.slice().buffer).nodeChanges.filter(
    (record) => record.name === 'Card' && record.locked
  )
  expect(frames).toHaveLength(1)
  expect(frames[0].fillPaints?.[0]?.image?.hash).toBeDefined()

  const read = expectDefined(
    collectAllNodes(await parseFigFile(bytes.slice().buffer)).find((item) => item.name === 'Card')
  )
  expect(read.effects.map((effect) => effect.type)).toEqual(['SHADER', 'DROP_SHADOW', 'SHADER'])
  const presets = read.effects.map((effect) => shaderOfEffect(read, effect)?.preset)
  expect(presets).toEqual([PRESET, undefined, { components: [{ type: 'Twirl' }] }])
})
