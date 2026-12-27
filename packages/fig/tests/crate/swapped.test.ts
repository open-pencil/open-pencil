import { describe, expect, test } from 'bun:test'

import {
  compareLayers,
  expectSameFields,
  openWithCrate,
  readFieldsWithBoth
} from '#fig-tests/helpers/fig-crate'
import { figArchiveOf } from '#fig-tests/helpers/fig-fixtures'
import {
  HUGGED_LENGTH,
  MERGED_SWAPPING_ID,
  mergedSwapRecords,
  swappedHugRecords,
  type SwappedHugScene
} from '#fig-tests/helpers/instance-overrides/swapped-hug/records'
import {
  chosenAndScaledScenes,
  filledInRowScene,
  inFrameScenes,
  outerOverrideScenes,
  ownBoundWidthScene,
  stretchNotFillingLengthScenes,
  swappedBarScenes
} from '#fig-tests/helpers/instance-overrides/swapped-hug/scenes'
import {
  aliasBinding,
  COPIED_AND_OWN_MODES,
  COPIED_MODE_CLAIMED_BY_SWAP,
  COPIED_MODES_REPEATED_ON_ROOT,
  COPIED_MODE_ONLY_ON_ROOT,
  NARROW_WIDTH,
  ONLY_COPIED_MODES,
  outerOfSwappedRecords,
  REPLACEMENT_MODE_CLEARED_ON_ROOT,
  swappedLayerModeRecords,
  swappedLayerRecords,
  swappedToInstanceRecords,
  variableBinding,
  type Swap,
  type SwappedLayerBindings
} from '#fig-tests/helpers/swapped-layer'
import { interpretInstance } from '#fig/instance-overrides/interpret'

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

async function expectSameFieldsOf(records: NodeChange[]) {
  const archive = await figArchiveOf([...records, ...PUBLISHED_VARIABLES.map(publishedVariable)])
  expectSameFields(await readFieldsWithBoth(new Uint8Array(archive)))
}

const swaps = [
  ['an override', 'override'],
  ['a property', 'property']
] as const

const expectBothReadersAgree = (swap: Swap, bindings?: Partial<SwappedLayerBindings>) =>
  expectSameFieldsOf(swappedLayerRecords(swap, bindings))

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

  test.each(swaps)(
    'keeps the size of a layer swapped by %s on an axis whose binding it cleared itself',
    (_by, swap) => expectBothReadersAgree(swap, { placed: [{ variableField: 'WIDTH' }] })
  )

  test.each(swaps)(
    'sizes a layer swapped by %s for an instance from the bindings the instance inherits',
    (_by, swap) => expectSameFieldsOf(swappedToInstanceRecords(swap, 80))
  )

  test.each(swaps)(
    'sizes a scaled layer swapped by %s from its replacement once, at its scale',
    (_by, swap) =>
      expectSameFieldsOf(
        swappedLayerRecords(swap).map((record) =>
          record.guid?.localID === 4 && record.symbolData
            ? { ...record, symbolData: { ...record.symbolData, uniformScaleFactor: 2 } }
            : record
        )
      )
  )

  test('keeps the size of an instance expanding another instance that swapped its own root', () =>
    expectSameFieldsOf(outerOfSwappedRecords()))
})

describe('a layer swapped for a hugging component, from the Rust reader', () => {
  const fixed = { stackPrimarySizing: 'FIXED' } as const
  test.each<[string, Partial<SwappedHugScene>]>([
    ['takes the length of a horizontally hugging replacement', {}],
    ['takes the length of a vertically hugging replacement', { direction: 'VERTICAL' }],
    ['keeps the length the outer instance saves for its scaled bar', { outerSavesBar: true }],
    ['keeps the length its own record fixes', { placed: fixed }],
    [
      'hugs where its record copies the fixed length of the replaced one',
      { placed: fixed, replaced: fixed }
    ],
    ['keeps its length where the replacement fixes it', { replacement: fixed }],
    [
      'takes the thickness of a replacement hugging its counter axis',
      { replacement: { stackCounterSizing: 'RESIZE_TO_FIT', size: { x: HUGGED_LENGTH, y: 32 } } }
    ],
    ['keeps the length its parent stretches', filledInRowScene('HORIZONTAL', 'stretch')],
    ['keeps the length its parent grows', filledInRowScene('VERTICAL', 'grow')],
    ['keeps the width its own record binds', ownBoundWidthScene()],
    [
      'keeps its length where the replacement has no auto layout',
      {
        replacement: {
          stackMode: 'NONE',
          stackPrimarySizing: 'RESIZE_TO_FIT',
          stackCounterSizing: 'RESIZE_TO_FIT'
        }
      }
    ]
  ])('%s', (_case, scene) => expectSameFieldsOf(swappedHugRecords(scene)))

  test.each(stretchNotFillingLengthScenes())('hugs its length when stretched %s', (_case, scene) =>
    expectSameFieldsOf(swappedHugRecords(scene))
  )

  test.each(outerOverrideScenes())('sizes it as the outer instance that %s does', (_case, scene) =>
    expectSameFieldsOf(swappedHugRecords(scene))
  )

  test.each(inFrameScenes())('sizes it by its frame when %s', (_case, scene) =>
    expectSameFieldsOf(swappedHugRecords(scene))
  )

  test.each(chosenAndScaledScenes())('sizes it and its bar once when %s', (_case, scene) =>
    expectSameFieldsOf(swappedHugRecords(scene))
  )

  test.each(outerOverrideScenes())(
    'sizes it as the outer instance that %s does, where its record keeps no size',
    (_case, scene) =>
      expectSameFieldsOf(
        swappedHugRecords({ ...scene, placed: { ...scene.placed, size: undefined } })
      )
  )

  test('keeps the length the swap fixes when an outer instance expands the swapping one', () =>
    expectSameFieldsOf(mergedSwapRecords()))

  test.each(swappedBarScenes())(
    'keeps in place the layers of a bar the wrapping instance swaps, as is the layer by %s',
    (_case, scene) => expectSameFieldsOf(swappedHugRecords(scene))
  )

  test('hugs as an instance swapping its own root, read on its own', async () => {
    const records = mergedSwapRecords({ fixed: false })
    const crate = await openWithCrate(new Uint8Array(await figArchiveOf(records)))
    const read = interpretInstance(records, MERGED_SWAPPING_ID)
    expect(compareLayers(read, crate, MERGED_SWAPPING_ID).differences).toEqual([])
  })
})

/** A page where an instance of Row swaps the nested instance of Original for Replacement. */
function swappedNestedRecords(nested: Partial<NodeChange>, original: Partial<NodeChange>) {
  const onPage = (position: string) => ({ parentIndex: { guid: guid(10), position } })
  return [
    { guid: guid(0), type: 'DOCUMENT' },
    { guid: guid(10), type: 'CANVAS', parentIndex: { guid: guid(0), position: '!' } },
    {
      guid: guid(1),
      type: 'SYMBOL',
      name: 'Original',
      ...onPage('!'),
      cornerRadius: 4,
      ...original
    },
    {
      guid: guid(2),
      type: 'SYMBOL',
      name: 'Replacement',
      ...onPage('"'),
      cornerRadius: 12,
      effects: [
        { type: 'DROP_SHADOW', visible: true, radius: 16, color: { r: 0, g: 0, b: 0, a: 1 } }
      ]
    },
    { guid: guid(3), type: 'SYMBOL', name: 'Row', ...onPage('#') },
    {
      guid: guid(4),
      type: 'INSTANCE',
      parentIndex: { guid: guid(3), position: '!' },
      symbolData: { symbolID: guid(1) },
      cornerRadius: 4,
      ...nested
    },
    {
      guid: guid(5),
      type: 'INSTANCE',
      ...onPage('$'),
      symbolData: {
        symbolID: guid(3),
        symbolOverrides: [{ guidPath: { guids: [guid(4)] }, overriddenSymbolID: guid(2) }]
      }
    }
  ] as NodeChange[]
}

/** Effect styles on an internal page: an active one and two Figma deleted. */
function effectStyles(radius: number): NodeChange[] {
  const style = (localID: number, deleted: boolean): NodeChange => ({
    guid: guid(localID),
    type: 'RECTANGLE',
    name: `Shadow ${localID}`,
    styleType: 'EFFECT',
    ...(deleted ? { isSoftDeleted: true } : {}),
    parentIndex: { guid: guid(20), position: String.fromCharCode(33 + localID - 70) },
    effects: [{ type: 'DROP_SHADOW', visible: true, radius, color: { r: 0, g: 0, b: 0, a: 1 } }]
  })
  return [
    {
      guid: guid(20),
      type: 'CANVAS',
      internalOnly: true,
      parentIndex: { guid: guid(0), position: '"' }
    },
    style(70, false),
    style(71, true),
    style(72, true)
  ]
}

describe('fields a swapped layer keeps from its record, from the Rust reader', () => {
  test('keeps a length a scaled record saved in placed units', () => {
    const symbolData = { symbolID: guid(1), uniformScaleFactor: 2 }
    return expectSameFieldsOf(swappedNestedRecords({ symbolData }, {}))
  })

  const shadow = {
    type: 'DROP_SHADOW',
    visible: true,
    radius: 4,
    color: { r: 0, g: 0, b: 0, a: 1 }
  }

  test('keeps the values of a style the record changed, even equal ones', () =>
    expectSameFieldsOf(
      swappedNestedRecords(
        { styleIdForEffect: { guid: guid(71) }, effects: [shadow] } as Partial<NodeChange>,
        { styleIdForEffect: { guid: guid(70) }, effects: [shadow] } as Partial<NodeChange>
      )
    ))

  test('leaves the values of a deleted style the record named to the replacement', () =>
    expectSameFieldsOf([
      ...swappedNestedRecords(
        { styleIdForEffect: { guid: guid(71) }, effects: [shadow] } as Partial<NodeChange>,
        { styleIdForEffect: { guid: guid(70) }, effects: [shadow] } as Partial<NodeChange>
      ),
      ...effectStyles(4)
    ]))

  test('keeps the record detached from a deleted style other than the replaced one', () =>
    expectSameFieldsOf([
      ...swappedNestedRecords(
        { styleIdForEffect: { guid: guid(71) }, effects: [shadow] } as Partial<NodeChange>,
        { styleIdForEffect: { guid: guid(72) }, effects: [shadow] } as Partial<NodeChange>
      ).map((record) =>
        record.name === 'Replacement' ? { ...record, styleIdForEffect: { guid: guid(70) } } : record
      ),
      ...effectStyles(4)
    ]))

  test('keeps the value a binding of its own falls back to', () =>
    expectSameFieldsOf(
      swappedNestedRecords(
        { parameterConsumptionMap: { entries: [variableBinding('CORNER_RADIUS', guid(60))] } },
        {}
      )
    ))
})

describe('the modes of a swapped layer from the Rust reader', () => {
  test.each(swaps)(
    "keeps a layer swapped by %s in its replacement's mode under its own",
    (_by, swap) => expectSameFieldsOf(swappedLayerModeRecords(swap, COPIED_AND_OWN_MODES))
  )

  test.each(swaps)('leaves a layer swapped by %s without the mode it only copied', (_by, swap) =>
    expectSameFieldsOf(swappedLayerModeRecords(swap, ONLY_COPIED_MODES))
  )

  test.each(swaps)(
    'keeps a layer swapped by %s in the copied mode the outer instance claims',
    (_by, swap) => expectSameFieldsOf(swappedLayerModeRecords(swap, COPIED_MODE_CLAIMED_BY_SWAP))
  )

  test.each(swaps)(
    'leaves a layer swapped by %s without the copied mode its root override repeats',
    (_by, swap) => expectSameFieldsOf(swappedLayerModeRecords(swap, COPIED_MODES_REPEATED_ON_ROOT))
  )

  test.each(swaps)(
    "leaves a layer swapped by %s without the replacement's mode its root override clears",
    (_by, swap) =>
      expectSameFieldsOf(swappedLayerModeRecords(swap, REPLACEMENT_MODE_CLEARED_ON_ROOT))
  )

  test.each(swaps)(
    'keeps a layer swapped by %s for a missing component in the mode its root override pins',
    (_by, swap) =>
      expectSameFieldsOf(swappedLayerModeRecords(swap, COPIED_MODE_ONLY_ON_ROOT, guid(99)))
  )
})
