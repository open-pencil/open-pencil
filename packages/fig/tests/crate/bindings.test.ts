import { expect, test } from 'bun:test'

import { ALIAS_MODE_DOCUMENTS } from '#fig-tests/helpers/bindings/alias-modes'
import {
  COLLECTION,
  documentRecords,
  LOCKED_RATIO_DOCUMENTS,
  MODES,
  nestedInstanceRecords,
  PAGE
} from '#fig-tests/helpers/bindings/locked-ratio'
import { scaledInstanceBindingItsPadding } from '#fig-tests/helpers/bindings/scaled-instance'
import {
  INSTANCE_SCALE,
  scaledCards,
  withShaderEffectFirst
} from '#fig-tests/helpers/bindings/scaled-shadow'
import { TEXT_PATH_DOCUMENTS } from '#fig-tests/helpers/bindings/text-path'
import { figArchiveOf } from '#fig-tests/helpers/fig-fixtures'
import { boundNestedScaledText } from '#fig-tests/helpers/instance-overrides/nested-scale'
import {
  bindingDifferences,
  readBindingsWithCrate,
  readerBindings
} from '#fig-tests/helpers/scene-graph-crate/bindings'

import type { NodeChange } from '@open-pencil/kiwi/fig/codec'
import { guid } from '@open-pencil/test-support/fig/guid'
import { readFixtureBytes } from '@open-pencil/test-support/paths'

async function expectCrateBindsAsReader(records: NodeChange[]) {
  const file = new Uint8Array(await figArchiveOf(records))
  const { compared, differences } = bindingDifferences(
    readerBindings(file),
    await readBindingsWithCrate(file)
  )
  expect(differences).toEqual([])
  expect(compared).toBeGreaterThan(0)
}

const FIXTURES = ['gold-preview.fig', 'variable-override-precedence.fig']

test.each(FIXTURES)(
  'the scene graph crate gives the layers of %s the values their variables give them',
  async (fixture) => {
    const file = readFixtureBytes(fixture)
    const { compared, differences } = bindingDifferences(
      readerBindings(file),
      await readBindingsWithCrate(file)
    )
    expect(differences).toEqual([])
    expect(compared).toBeGreaterThan(0)
  }
)

test.each(Object.entries(LOCKED_RATIO_DOCUMENTS))(
  'the scene graph crate sizes a layer with a locked ratio as the reader does: %s',
  async (_, records) => {
    await expectCrateBindsAsReader(records)
  }
)

test.each(Object.entries(TEXT_PATH_DOCUMENTS))(
  'the scene graph crate gives text on a path what its variables give it, as the reader does: %s',
  async (_, records) => {
    await expectCrateBindsAsReader(records)
  }
)

test.each(['component', 'inner override', 'outer override'] as const)(
  'the scene graph crate scales a font size bound in the %s through nested instances as the reader does',
  async (placement) => {
    await expectCrateBindsAsReader(boundNestedScaledText(placement, 10))
  }
)

test('the scene graph crate scales what a scaled instance binds on itself as the reader does', async () => {
  await expectCrateBindsAsReader(scaledInstanceBindingItsPadding())
})

test.each(Object.entries(ALIAS_MODE_DOCUMENTS))(
  'the scene graph crate resolves an alias in the mode a layer is in for its collection: %s',
  async (_, records) => {
    await expectCrateBindsAsReader(records)
  }
)

test.each([
  ['a constant times a variable', 2],
  ['a variable alone in the effects a scaled instance writes', 1 / INSTANCE_SCALE]
])('the scene graph crate scales a shadow bound to %s as the reader does', async (_, factor) => {
  await expectCrateBindsAsReader(scaledCards({ factor, instanceWritesEffects: true }))
})

// The reader rejects a file with such a scale, so the crate is compared with itself.
test.each([0, -INSTANCE_SCALE, Number.NaN, Number.POSITIVE_INFINITY])(
  'the scene graph crate reads an instance scale of %p as no scale',
  async (uniformScaleFactor) => {
    const bindingsAt = async (scale: number) => {
      const records = scaledCards({ factor: 2, instanceWritesEffects: true }).map((record) =>
        record.symbolData
          ? { ...record, symbolData: { ...record.symbolData, uniformScaleFactor: scale } }
          : record
      )
      return readBindingsWithCrate(new Uint8Array(await figArchiveOf(records)))
    }
    const unscaled = await bindingsAt(1)
    expect(JSON.stringify(unscaled)).toContain('effects/0/radius')
    expect(await bindingsAt(uniformScaleFactor)).toEqual(unscaled)
  }
)

test('the scene graph crate counts a shader effect before a bound shadow, as the reader does', async () => {
  await expectCrateBindsAsReader(
    withShaderEffectFirst(scaledCards({ factor: 1, instanceWritesEffects: false }))
  )
})

const SHOWN_IN_SECOND_MODE: NodeChange = {
  guid: guid(7),
  type: 'VARIABLE',
  variableResolvedType: 'BOOLEAN',
  variableSetID: { guid: COLLECTION },
  variableDataValues: {
    entries: MODES.map((modeID, index) => ({
      modeID,
      variableData: { dataType: 'BOOLEAN', value: { boolValue: index === 1 } }
    }))
  }
}

test('the scene graph crate keeps a layer an outer instance hides hidden, as the reader does', async () => {
  const records = [
    ...documentRecords({}),
    SHOWN_IN_SECOND_MODE,
    ...nestedInstanceRecords(
      {
        visible: false,
        variableConsumptionMap: {
          entries: [
            {
              variableField: 'VISIBLE',
              variableData: {
                dataType: 'ALIAS',
                resolvedDataType: 'BOOLEAN',
                value: { alias: { guid: guid(7) } }
              }
            }
          ]
        }
      },
      { visible: false }
    )
  ]
  await expectCrateBindsAsReader(records)
})

test('the scene graph crate binds a layer to the first of two variables sharing its library key', async () => {
  const published = { key: 'width', version: '1' }
  const records = [
    ...documentRecords({ 7: [30, 40], 8: [50, 60] }).map((record) =>
      record.type === 'VARIABLE' ? { ...record, ...published } : record
    ),
    {
      guid: guid(20),
      type: 'RECTANGLE' as const,
      parentIndex: { guid: PAGE, position: '!' },
      size: { x: 10, y: 10 },
      variableConsumptionMap: {
        entries: [
          {
            variableField: 'WIDTH' as const,
            variableData: {
              dataType: 'ALIAS' as const,
              resolvedDataType: 'FLOAT' as const,
              value: { alias: { assetRef: published } }
            }
          }
        ]
      }
    }
  ]
  await expectCrateBindsAsReader(records)
})
