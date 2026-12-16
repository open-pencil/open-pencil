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
  swappedLayerModeRecords,
  COPIED_AND_OWN_MODES,
  COPIED_MODE_CLAIMED_BY_SWAP,
  COPIED_MODES_REPEATED_ON_ROOT,
  COPIED_MODE_ONLY_ON_ROOT,
  DARK_MODE,
  LARGE_MODE,
  ONLY_COPIED_MODES,
  SIZE_SET,
  SMALL_MODE,
  THEME_SET,
  type SwappedLayerBindings,
  type SwappedLayerModes,
  type Swap
} from '#fig-tests/helpers/swapped-layer'
import { interpretInstance } from '#fig/instance-overrides/interpret'
import { variableModeLayer } from '#fig/node-change/variable/maps'

import { guid } from '@open-pencil/test-support/fig/guid'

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

const swapsBy = [
  ['an override', 'override'],
  ['a property', 'property']
] as const

describe.each(swapsBy)('the modes of a layer swapped by %s', (_by, swap) => {
  const modesOf = (modes: SwappedLayerModes) => {
    const outer = interpretInstance(swappedLayerModeRecords(swap, modes), OUTER_INSTANCE_ID)
    return variableModeLayer(outer.children[0]?.properties ?? {})
  }
  const key = (localID: number) => `1:${localID}`
  const largeAndDark = new Map([
    [key(SIZE_SET), key(LARGE_MODE)],
    [key(THEME_SET), key(DARK_MODE)]
  ])

  test("are the replacement's under the ones the layer did not copy", () => {
    expect(modesOf(COPIED_AND_OWN_MODES)).toEqual(largeAndDark)
  })

  test('keep a copied mode the outer instance claims', () => {
    expect(modesOf(COPIED_MODE_CLAIMED_BY_SWAP)).toEqual(
      new Map([
        [key(SIZE_SET), key(SMALL_MODE)],
        [key(THEME_SET), key(DARK_MODE)]
      ])
    )
  })

  test('drop a copied mode its root override repeats', () => {
    expect(modesOf(COPIED_MODES_REPEATED_ON_ROOT)).toEqual(largeAndDark)
  })

  test('are none where the layer only copied them and the replacement pins none', () => {
    expect(modesOf(ONLY_COPIED_MODES).size).toBe(0)
  })

  test('keep what its root override pins where the replacement is missing', () => {
    const records = swappedLayerModeRecords(swap, COPIED_MODE_ONLY_ON_ROOT, guid(99))
    const missing: string[] = []
    const outer = interpretInstance(records, OUTER_INSTANCE_ID, {
      onMissingComponent: ({ componentId }) => missing.push(componentId)
    })
    const modes = variableModeLayer(outer.children[0]?.properties ?? {})
    expect(missing).toEqual([key(99)])
    expect(modes).toEqual(new Map([[key(SIZE_SET), key(SMALL_MODE)]]))
  })
})
