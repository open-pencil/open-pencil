import { describe, expect, test } from 'bun:test'

import {
  DIMMED,
  NARROW_WIDTH,
  OUTER_INSTANCE_ID,
  swappedLayerRecords,
  variableBinding,
  WIDE_WIDTH,
  type SwappedLayerBindings,
  type Swap
} from '#fig-tests/helpers/swapped-layer'
import { interpretInstance } from '#fig/instance-overrides/interpret'

function swappedLayer(swap: Swap, bindings?: Partial<SwappedLayerBindings>) {
  return interpretInstance(swappedLayerRecords(swap, bindings), OUTER_INSTANCE_ID).children[0]
}

describe.each(['override', 'property'] as const)('a layer swapped by an outer %s', (swap) => {
  test('takes the bindings it only copied from the replaced component from the replacement', () => {
    const entries = swappedLayer(swap).properties.parameterConsumptionMap?.entries ?? []
    expect(entries).toContainEqual(variableBinding('WIDTH', WIDE_WIDTH))
    expect(entries).not.toContainEqual(variableBinding('WIDTH', NARROW_WIDTH))
  })

  test('keeps a binding of its own', () => {
    const entries = swappedLayer(swap).properties.parameterConsumptionMap?.entries ?? []
    expect(entries).toContainEqual(variableBinding('OPACITY', DIMMED))
  })

  test("takes the replacement's size on the axis it binds, unpinned", () => {
    const layer = swappedLayer(swap)
    expect(layer.properties.size).toEqual({ x: 64, y: 20 })
    expect(layer.derivedSize).toBeUndefined()
  })

  test('keeps its own size on an axis whose binding the replacement cleared', () => {
    const layer = swappedLayer(swap, { replacement: [{ variableField: 'WIDTH' }] })
    expect(layer.properties.size).toEqual({ x: 32, y: 20 })
  })
})
