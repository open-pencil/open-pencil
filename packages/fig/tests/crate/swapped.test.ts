import { describe, test } from 'bun:test'

import { expectSameFields, readFieldsWithBoth } from '#fig-tests/helpers/fig-crate'
import { figArchiveOf } from '#fig-tests/helpers/fig-fixtures'
import {
  aliasBinding,
  NARROW_WIDTH,
  swappedLayerRecords,
  variableBinding,
  type Swap,
  type SwappedLayerBindings
} from '#fig-tests/helpers/swapped-layer'

import type { NodeChange, VariableAliasValue } from '@open-pencil/kiwi/fig/codec'
import { guid } from '@open-pencil/test-support/fig/guid'

const PUBLISHED_VARIABLES = [60, 61, 62]

const publishedVariable = (localID: number): NodeChange => ({
  guid: guid(localID),
  type: 'VARIABLE',
  name: `variable ${localID}`,
  key: `variable-${localID}`,
  version: '1:1'
})

async function expectBothReadersAgree(swap: Swap, bindings?: Partial<SwappedLayerBindings>) {
  const records = [
    ...swappedLayerRecords(swap, bindings),
    ...PUBLISHED_VARIABLES.map(publishedVariable)
  ]
  const archive = await figArchiveOf(records)
  expectSameFields(await readFieldsWithBoth(new Uint8Array(archive)))
}

describe('a swapped layer from the Rust reader', () => {
  const local = (localID: number): VariableAliasValue => ({ guid: guid(localID) })
  const library = (localID: number): VariableAliasValue => ({
    assetRef: { key: `variable-${localID}`, version: '1:1' }
  })

  test.each([
    ['an override', 'local', 'override', local],
    ['an override', 'library', 'override', library],
    ['a property', 'local', 'property', local]
  ] as const)(
    "gives a layer swapped by %s its replacement's bindings over the %s copies of the replaced one",
    (_by, _reference, swap, aliasOf) =>
      expectBothReadersAgree(swap, {
        replaced: [aliasBinding('OPACITY', aliasOf(60))],
        replacement: [aliasBinding('OPACITY', aliasOf(61))],
        placed: [aliasBinding('OPACITY', aliasOf(60)), aliasBinding('STROKE_WEIGHT', aliasOf(62))]
      })
  )

  const swaps = [
    ['an override', 'override'],
    ['a property', 'property']
  ] as const

  test.each(swaps)(
    'sizes a layer swapped by %s from its replacement on the axis the replacement binds',
    (_by, swap) => expectBothReadersAgree(swap)
  )

  test.each(swaps)(
    'keeps the size of a layer swapped by %s on an axis whose binding the replacement cleared',
    (_by, swap) =>
      expectBothReadersAgree(swap, {
        replacement: [{ variableField: 'WIDTH' }],
        placed: [variableBinding('WIDTH', NARROW_WIDTH)]
      })
  )
})
