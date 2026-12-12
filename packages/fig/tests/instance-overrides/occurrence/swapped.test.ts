import { describe, expect, test } from 'bun:test'

import {
  DIMMED,
  NARROW_WIDTH,
  OUTER_INSTANCE_ID,
  OUTER_OF_SWAPPED_ID,
  outerOfSwappedRecords,
  swappedLayerRecords,
  swappedToInstanceRecords,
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

  test('keeps its own size on an axis whose binding it cleared itself', () => {
    const layer = swappedLayer(swap, { placed: [{ variableField: 'WIDTH' }] })
    const entries = layer.properties.parameterConsumptionMap?.entries ?? []
    expect(entries).not.toContainEqual(variableBinding('WIDTH', WIDE_WIDTH))
    expect(layer.properties.size).toEqual({ x: 32, y: 20 })
  })
})

test('sizes a layer swapped for an instance from the bindings the instance inherits', () => {
  const layer = interpretInstance(swappedToInstanceRecords('override', 80), OUTER_INSTANCE_ID)
  expect(layer.children[0]?.properties.size).toEqual({ x: 80, y: 20 })
})

test('keeps the size of an instance expanding another instance that swapped its own root', () => {
  const outer = interpretInstance(outerOfSwappedRecords(), OUTER_OF_SWAPPED_ID)
  expect(outer.properties.size).toEqual({ x: 100, y: 24 })
})
