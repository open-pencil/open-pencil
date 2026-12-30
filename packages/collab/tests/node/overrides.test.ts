import { expect, test } from 'bun:test'

import { readOverrides } from '#collab/node/overrides'

import { serializeInstanceOverrideState } from '@open-pencil/scene-graph/instances/overrides'

test('drops a saved override of a field that copies now follow, such as a cell', () => {
  const cell = { column: 2, row: 1, columnSpan: 1, rowSpan: 1 }
  const fields = new Map<string, unknown>([
    ['gridPosition', cell],
    ['gridColumnGap', 8]
  ])
  const saved = serializeInstanceOverrideState({
    self: new Map(),
    layers: new Map([['layer', fields]])
  })
  const layer = readOverrides(saved).layers.get('layer')
  expect(layer && [...layer.keys()]).toEqual(['gridColumnGap'])
})
