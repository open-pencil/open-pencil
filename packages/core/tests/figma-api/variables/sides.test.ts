import { expect, test } from 'bun:test'

import { createAPI } from '#core-tests/helpers/figma-api'

import { FigmaAPI } from '@open-pencil/core/figma-api'
import { SceneGraph } from '@open-pencil/scene-graph'
import { setInstanceOverride } from '@open-pencil/scene-graph/instances/overrides'

// Expected values were recorded by running the same calls in Figma desktop 126.

function boundFrame() {
  const api = createAPI()
  const collection = api.variables.createVariableCollection('Tokens')
  const size = api.variables.createVariable('size', collection, 'FLOAT')
  size.setValueForMode(collection.defaultModeId, 7)
  const frame = api.createFrame()
  frame.strokes = [{ type: 'SOLID', color: { r: 0, g: 0, b: 0 } }]
  return { size, frame }
}

type SideWeights = Record<
  'strokeTopWeight' | 'strokeRightWeight' | 'strokeBottomWeight' | 'strokeLeftWeight',
  number
>

const sideWeights = (frame: SideWeights) => [
  frame.strokeTopWeight,
  frame.strokeRightWeight,
  frame.strokeBottomWeight,
  frame.strokeLeftWeight
]

test('binding the stroke weight of sides apart gives every side its value', () => {
  const { size, frame } = boundFrame()
  frame.strokeTopWeight = 1
  frame.strokeRightWeight = 2
  frame.strokeBottomWeight = 3
  frame.strokeLeftWeight = 4
  frame.setBoundVariable('strokeWeight', size)
  expect(sideWeights(frame)).toEqual([7, 7, 7, 7])
  frame.setBoundVariable('strokeWeight', null)
  expect(sideWeights(frame)).toEqual([7, 7, 7, 7])
})

test('binding one stroke side of a uniform stroke keeps the others at its weight', () => {
  const { size, frame } = boundFrame()
  frame.strokeWeight = 2
  frame.setBoundVariable('strokeTopWeight', size)
  expect(sideWeights(frame)).toEqual([7, 2, 2, 2])
  frame.setBoundVariable('strokeTopWeight', null)
  expect(sideWeights(frame)).toEqual([7, 2, 2, 2])
})

test('binding one corner of uniform corners keeps the others at the radius', () => {
  const { size, frame } = boundFrame()
  frame.cornerRadius = 5
  frame.setBoundVariable('topLeftRadius', size)
  const corners = [frame.topLeftRadius, frame.topRightRadius, frame.bottomRightRadius]
  expect([...corners, frame.bottomLeftRadius]).toEqual([7, 5, 5, 5])
})

function twoVariables() {
  const api = createAPI()
  const collection = api.variables.createVariableCollection('Tokens')
  const mode = collection.defaultModeId
  const a = api.variables.createVariable('a', collection, 'FLOAT')
  const b = api.variables.createVariable('b', collection, 'FLOAT')
  a.setValueForMode(mode, 7)
  b.setValueForMode(mode, 3)
  const named = (node: { boundVariables?: object }) =>
    Object.entries(node.boundVariables ?? {})
      .filter(([, alias]) => !Array.isArray(alias))
      .map(([field, alias]) => `${field}:${alias.id === a.id ? 'a' : 'b'}`)
      .sort()
  return { api, mode, a, b, named }
}

/** A component with one stroked rectangle, and that rectangle's copy in an instance of it. */
function componentLayer(api: ReturnType<typeof createAPI>) {
  const component = api.createComponent()
  const layer = api.createRectangle()
  component.appendChild(layer)
  layer.strokes = [{ type: 'SOLID', color: { r: 0, g: 0, b: 0 } }]
  const copy = component.createInstance().children[0]
  if (copy?.type !== 'RECTANGLE') throw new Error('Missing copy')
  return { layer, copy }
}

test('binding the stroke weight binds each side, and unbinding it as a whole keeps them', () => {
  const { api, a, named } = twoVariables()
  const frame = api.createFrame()
  frame.strokes = [{ type: 'SOLID', color: { r: 0, g: 0, b: 0 } }]
  frame.setBoundVariable('strokeWeight', a)
  const sides = ['strokeBottomWeight', 'strokeLeftWeight', 'strokeRightWeight', 'strokeTopWeight']
  expect(named(frame)).toEqual(sides.map((side) => `${side}:a`))
  frame.setBoundVariable('strokeWeight', null)
  expect(named(frame)).toEqual(sides.map((side) => `${side}:a`))
})

test('a stroke side bound apart from the weight leaves the other sides following it', () => {
  const { api, mode, a, b } = twoVariables()
  const frame = api.createFrame()
  frame.strokes = [{ type: 'SOLID', color: { r: 0, g: 0, b: 0 } }]
  frame.setBoundVariable('strokeWeight', a)
  frame.setBoundVariable('strokeTopWeight', b)
  a.setValueForMode(mode, 9)
  expect(sideWeights(frame)).toEqual([3, 9, 9, 9])
  expect<number | symbol>(frame.strokeWeight).toBe(api.mixed)
})

test('a stroke side set inside an instance leaves the others following the component', () => {
  const { api, a } = twoVariables()
  const { layer, copy } = componentLayer(api)
  layer.strokeWeight = 2
  copy.setBoundVariable('strokeTopWeight', a)
  layer.strokeWeight = 6
  expect(sideWeights(copy)).toEqual([7, 6, 6, 6])
})

test('a corner bound inside an instance leaves the others following the component', () => {
  const { api, a } = twoVariables()
  const { layer, copy } = componentLayer(api)
  layer.cornerRadius = 5
  copy.setBoundVariable('topLeftRadius', a)
  layer.cornerRadius = 9
  const corners = [copy.topLeftRadius, copy.topRightRadius, copy.bottomRightRadius]
  expect([...corners, copy.bottomLeftRadius]).toEqual([7, 9, 9, 9])
})

test('a corner unbound inside an instance keeps its radius when the component rebinds', () => {
  const { api, a, b, named } = twoVariables()
  const { layer, copy } = componentLayer(api)
  layer.setBoundVariable('cornerRadius', a)
  copy.setBoundVariable('topLeftRadius', null)
  layer.setBoundVariable('cornerRadius', b)
  const corners = [copy.topLeftRadius, copy.topRightRadius, copy.bottomRightRadius]
  expect([...corners, copy.bottomLeftRadius]).toEqual([7, 3, 3, 3])
  expect(named(copy)).toEqual(['bottomLeftRadius:b', 'bottomRightRadius:b', 'topRightRadius:b'])
})

test('a binding unbound inside an instance keeps its value when the component changes', () => {
  const { api, mode, a, b } = twoVariables()
  a.setValueForMode(mode, 0.5)
  b.setValueForMode(mode, 0.25)
  const { layer, copy } = componentLayer(api)
  layer.setBoundVariable('opacity', a)
  copy.setBoundVariable('opacity', null)
  layer.setBoundVariable('opacity', b)
  expect(copy.opacity).toBe(0.5)
})

test('a stroke side set inside an instance leaves the layer’s other bindings following', () => {
  const graph = new SceneGraph()
  const api = new FigmaAPI(graph)
  const collection = api.variables.createVariableCollection('Tokens')
  const mode = collection.defaultModeId
  const a = api.variables.createVariable('a', collection, 'FLOAT')
  const b = api.variables.createVariable('b', collection, 'FLOAT')
  a.setValueForMode(mode, 0.5)
  b.setValueForMode(mode, 0.25)
  const component = api.createComponent()
  const layer = api.createRectangle()
  component.appendChild(layer)
  layer.strokes = [{ type: 'SOLID', color: { r: 0, g: 0, b: 0 } }]
  // A whole weight binding, as a .fig file holds it, which a side set apart moves to the sides.
  graph.bindVariable(layer.id, 'strokeWeight', a.id)
  layer.setBoundVariable('opacity', a)
  const copy = component.createInstance().children[0]
  if (copy?.type !== 'RECTANGLE') throw new Error('Missing copy')
  copy.strokeTopWeight = 4
  layer.setBoundVariable('opacity', b)
  expect(copy.opacity).toBe(0.25)
})

test('a binding unbound and bound again inside an instance follows its new variable', () => {
  const api = createAPI()
  const collection = api.variables.createVariableCollection('Tokens')
  const mode = collection.defaultModeId
  const shown = api.variables.createVariable('shown', collection, 'BOOLEAN')
  const hidden = api.variables.createVariable('hidden', collection, 'BOOLEAN')
  shown.setValueForMode(mode, true)
  hidden.setValueForMode(mode, false)
  const { layer, copy } = componentLayer(api)
  layer.setBoundVariable('visible', shown)
  copy.setBoundVariable('visible', null)
  copy.setBoundVariable('visible', hidden)
  expect(copy.visible).toBe(false)
  hidden.setValueForMode(mode, true)
  expect(copy.visible).toBe(true)
})

test('a stroke side set in a rescaled instance leaves the others following the component', () => {
  const api = createAPI()
  const component = api.createComponent()
  const layer = api.createRectangle()
  component.appendChild(layer)
  layer.strokes = [{ type: 'SOLID', color: { r: 0, g: 0, b: 0 } }]
  layer.strokeWeight = 0.1
  const instance = component.createInstance()
  instance.rescale(1.5)
  instance.rescale(1.5)
  const copy = instance.children[0]
  if (copy?.type !== 'RECTANGLE') throw new Error('Missing copy')
  copy.strokeTopWeight = 1
  layer.strokeWeight = 0.2
  expect(sideWeights(copy).slice(1)).toEqual([0.45, 0.45, 0.45])
})

test('a stroke side set apart from a weight an instance bound keeps the others bound', () => {
  const graph = new SceneGraph()
  const api = new FigmaAPI(graph)
  const collection = api.variables.createVariableCollection('Tokens')
  const a = api.variables.createVariable('a', collection, 'FLOAT')
  a.setValueForMode(collection.defaultModeId, 7)
  const component = api.createComponent()
  const layer = api.createRectangle()
  component.appendChild(layer)
  layer.strokes = [{ type: 'SOLID', color: { r: 0, g: 0, b: 0 } }]
  layer.strokeWeight = 7
  const copy = component.createInstance().children[0]
  if (copy?.type !== 'RECTANGLE') throw new Error('Missing copy')
  // The whole binding, as a document gives an instance's layer.
  graph.bindVariable(copy.id, 'strokeWeight', a.id)
  copy.strokeTopWeight = 4
  layer.strokeWeight = 5
  a.setValueForMode(collection.defaultModeId, 9)
  expect(sideWeights(copy).slice(1)).toEqual([9, 9, 9])
})

test('a binding replaces a visibility kept by an instance between the layer and the outermost', () => {
  const graph = new SceneGraph()
  const api = new FigmaAPI(graph)
  const collection = api.variables.createVariableCollection('Tokens')
  const hidden = api.variables.createVariable('hidden', collection, 'BOOLEAN')
  hidden.setValueForMode(collection.defaultModeId, false)
  const inner = api.createComponent()
  inner.appendChild(api.createRectangle())
  const middle = api.createComponent()
  middle.appendChild(inner.createInstance())
  const outer = api.createComponent()
  outer.appendChild(middle.createInstance())
  const instance = outer.createInstance()
  const between = instance.children[0]
  const leaf = between?.type === 'INSTANCE' ? between.children[0]?.children[0] : undefined
  if (!between || !leaf) throw new Error('Missing copies')
  // A kept value on the instance in between, as a swap leaves it there.
  const state = graph.getNode(between.id)?.instanceOverrides
  if (!state) throw new Error('Missing instance')
  setInstanceOverride(state, between.id, leaf.id, 'visible')
  graph.updateNode(between.id, { instanceOverrides: state })
  leaf.setBoundVariable('visible', hidden)
  expect(leaf.visible).toBe(false)
})

test('a side the component bound alone keeps following it when an instance sets one apart', () => {
  const graph = new SceneGraph()
  const api = new FigmaAPI(graph)
  const collection = api.variables.createVariableCollection('Tokens')
  const mode = collection.defaultModeId
  const [a, b, c] = ['a', 'b', 'c'].map((name, index) => {
    const variable = api.variables.createVariable(name, collection, 'FLOAT')
    variable.setValueForMode(mode, 7 + index)
    return variable
  })
  if (!a || !b || !c) throw new Error('Missing variables')
  const component = api.createComponent()
  const layer = api.createRectangle()
  component.appendChild(layer)
  layer.strokes = [{ type: 'SOLID', color: { r: 0, g: 0, b: 0 } }]
  layer.strokeWeight = 7
  graph.bindVariable(layer.id, 'borderRightWeight', b.id)
  const copy = component.createInstance().children[0]
  if (copy?.type !== 'RECTANGLE') throw new Error('Missing copy')
  graph.bindVariable(copy.id, 'strokeWeight', a.id)
  copy.strokeTopWeight = 4
  layer.setBoundVariable('strokeRightWeight', c)
  expect(copy.strokeRightWeight).toBe(9)
})
