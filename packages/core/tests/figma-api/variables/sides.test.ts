import { expect, test } from 'bun:test'

import { createAPI } from '#core-tests/helpers/figma-api'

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
