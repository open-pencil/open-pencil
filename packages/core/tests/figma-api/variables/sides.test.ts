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

const sideWeights = (frame: ReturnType<typeof boundFrame>['frame']) => [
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
