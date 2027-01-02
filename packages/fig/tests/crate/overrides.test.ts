import { describe, expect, test } from 'bun:test'

import { propertyBinding } from '#fig-tests/helpers/component-props'
import {
  instanceOf,
  INTERNAL_PAGE,
  layersOf,
  record
} from '#fig-tests/helpers/scene-graph-crate/documents'
import { OVERRIDE_FIELDS, type RawOverrideField } from '#fig/instance-overrides/fields'
import { mapValues, uniq } from 'es-toolkit'

import type { NodeChange, PluginData } from '@open-pencil/kiwi/fig/codec'
import { UNSET_GUID } from '@open-pencil/kiwi/fig/guid'
import {
  OPEN_PENCIL_PLUGIN_DATA,
  OPEN_PENCIL_PLUGIN_ID
} from '@open-pencil/scene-graph/plugin-data'
import { guid } from '@open-pencil/test-support/fig/guid'

const INSTANCE = 9

type Entry = [path: number[], fields: Record<string, unknown>]

/** An instance of `component` whose record holds these entries, each by the path it addresses. */
function changed(component: number, entries: Entry[]): Partial<NodeChange> {
  const symbolData = {
    symbolID: guid(component),
    symbolOverrides: entries.map(([path, fields]) => ({
      guidPath: { guids: path.map((id) => guid(id)) },
      ...fields
    }))
  }
  return { symbolData }
}

/** The instance on the page whose overrides the tests read. */
const overriding = (component: number, entries: Entry[]) =>
  record(INSTANCE, 'INSTANCE', changed(component, entries))

/** What both readers say the instance overrides, by path. */
async function overridesIn(records: NodeChange[]): Promise<Record<string, string[]> | undefined> {
  return (await layersOf(records)).find(({ id }) => id === `1:${INSTANCE}`)?.overrides
}

const alias = (variable: number) => ({
  dataType: 'ALIAS',
  value: { alias: { guid: guid(variable) } }
})
const text = (characters: string) => ({ textValue: { characters } })

type FieldWithDefault = {
  [Raw in RawOverrideField]: (typeof OVERRIDE_FIELDS)[Raw] extends { absent: unknown } ? Raw : never
}[RawOverrideField]

/** A value to claim for each field without a default of Figma's to claim. */
const CLAIMED_VALUES: Record<Exclude<RawOverrideField, FieldWithDefault>, unknown> = {
  name: 'Mine',
  opacity: 0.5,
  fontSize: 20,
  visible: false,
  variableModeBySetMap: { entries: [] },
  textData: { characters: 'Mine' },
  styleIdForText: { guid: UNSET_GUID },
  fillPaints: [{ type: 'SOLID' }],
  strokePaints: [{ type: 'SOLID' }],
  size: { x: 10, y: 20 },
  stackSpacing: 1,
  stackCounterSpacing: 1,
  stackHorizontalPadding: 1,
  stackVerticalPadding: 1,
  stackPaddingRight: 1,
  stackPaddingBottom: 1,
  gridColumnGap: 1,
  gridRowGap: 1,
  gridColumnsSizing: { entries: [] },
  gridRowsSizing: { entries: [] },
  textAutoResize: 'HEIGHT',
  stackChildPrimaryGrow: 1,
  stackPrimarySizing: 'FIXED',
  stackCounterSizing: 'FIXED',
  stackChildAlignSelf: 'STRETCH',
  count: 5,
  starInnerScale: 0.5,
  strokeWeight: 2,
  borderTopWeight: 1,
  borderRightWeight: 1,
  borderBottomWeight: 1,
  borderLeftWeight: 1,
  miterLimit: 2,
  stackWrap: 'WRAP',
  stackReverseZIndex: true,
  stackPrimaryAlignItems: 'CENTER',
  stackCounterAlignItems: 'CENTER',
  stackPositioning: 'ABSOLUTE',
  bordersTakeSpace: true,
  fontName: { family: 'Inter', style: 'Bold', postscript: '' },
  letterSpacing: { value: 1, units: 'PIXELS' },
  textAlignHorizontal: 'CENTER',
  textAlignVertical: 'CENTER',
  maxLines: 2
}

const COMPONENT_WITH_TEXT = [record(3, 'SYMBOL'), record(4, 'TEXT', {}, guid(3))]
/** A component holding an instance of the one with text. */
const NESTING = [
  ...COMPONENT_WITH_TEXT,
  record(5, 'SYMBOL'),
  record(6, 'INSTANCE', instanceOf(3), guid(5))
]

describe('the scene graph crate reads what an instance overrides as the reader does', () => {
  test('fields of its own and of its layers', async () => {
    const overrides = await overridesIn([
      ...NESTING,
      overriding(5, [
        [[5], { opacity: 0.5, stackPositioning: 'ABSOLUTE' }],
        [[6, 4], { visible: false, fontName: { family: 'Inter', style: 'Bold', postscript: '' } }],
        [[6], { size: { x: 10, y: 20 } }]
      ])
    ])
    expect(overrides).toEqual({
      '': ['layoutPositioning', 'opacity'],
      '1:6': ['height', 'width'],
      '1:6;1:4': ['fontFamily', 'fontStyle', 'fontWeight', 'italic', 'visible']
    })
  })

  test('every field an instance can claim', async () => {
    const claim = {
      ...mapValues(OVERRIDE_FIELDS, (field) => ('absent' in field ? field.absent : undefined)),
      ...CLAIMED_VALUES
    }
    const overrides = await overridesIn([...COMPONENT_WITH_TEXT, overriding(3, [[[4], claim]])])
    const claimed = Object.values(OVERRIDE_FIELDS).flatMap(({ scene }) => [...scene])
    expect(overrides).toEqual({ '1:4': uniq(claimed).sort() })
  })

  test('plugin data entry by entry, without what OpenPencil keeps there', async () => {
    const entry = (pluginID: string, key: string, value: string): PluginData => ({
      pluginID,
      key,
      value
    })
    const own = Object.values(OPEN_PENCIL_PLUGIN_DATA).map(({ key }) =>
      entry(OPEN_PENCIL_PLUGIN_ID, key, '')
    )
    const layers = await layersOf([
      record(3, 'SYMBOL'),
      record(4, 'TEXT', { pluginData: [entry('a', 'x', '1'), entry('a', 'y', '1')] }, guid(3)),
      overriding(3, [
        [
          [4],
          {
            pluginData: [
              ...own,
              entry('', 'shared-z', '2'),
              entry('a', 'x', ''),
              entry(OPEN_PENCIL_PLUGIN_ID, 'mine', '2')
            ]
          }
        ]
      ])
    ])
    expect(layers.find(({ id }) => id === `1:${INSTANCE}`)?.overrides).toEqual({
      '1:4': ['pluginData//shared-z', 'pluginData/a/x', 'pluginData/open-pencil/mine']
    })
  })

  test('text with its ranges, and a text style where one is taken or cleared, not one the file lacks', async () => {
    const style = (id: number) => ({ guid: guid(id) })
    const overrides = await overridesIn([
      record(3, 'SYMBOL'),
      record(4, 'TEXT', {}, guid(3)),
      record(5, 'TEXT', {}, guid(3)),
      record(6, 'TEXT', { styleIdForText: style(7) }, guid(3)),
      record(7, 'TEXT', { styleType: 'TEXT', fontSize: 20 }, INTERNAL_PAGE),
      overriding(3, [
        [[4], { textData: { characters: 'Hello' }, styleIdForText: style(7) }],
        [[5], { styleIdForText: { assetRef: { key: 'missing', version: '1' } }, opacity: 0.5 }],
        [[6], { styleIdForText: { guid: UNSET_GUID } }]
      ])
    ])
    expect(overrides?.['1:4']).toEqual(
      expect.arrayContaining(['fontSize', 'styleRuns', 'text', 'textParagraphs', 'textStyleId'])
    )
    expect(overrides?.['1:5']).toEqual(['opacity'])
    expect(overrides?.['1:6']).toEqual(expect.arrayContaining(['fontSize', 'textStyleId']))
  })

  test('the variables a claim binds on fields, paints, and effects, and those it unbinds', async () => {
    const overrides = await overridesIn([
      record(3, 'SYMBOL'),
      record(4, 'RECTANGLE', {}, guid(3)),
      overriding(3, [
        [
          [4],
          {
            fillPaints: [{ type: 'SOLID' }, { type: 'SOLID', colorVar: alias(30) }],
            effects: [
              { type: 'DROP_SHADOW', radius: 4, radiusVar: alias(31) },
              { type: 'FOREGROUND_BLUR', radius: 4 }
            ],
            variableConsumptionMap: {
              entries: [
                { variableField: 'OPACITY', variableData: alias(32) },
                { variableField: 'CORNER_RADIUS' }
              ]
            }
          }
        ]
      ])
    ])
    expect(overrides).toEqual({
      '1:4': [
        'boundVariables',
        'boundVariables/cornerRadius',
        'boundVariables/effects/0/radius',
        'boundVariables/fills/1/color',
        'boundVariables/opacity',
        'effects',
        'fills'
      ]
    })
  })

  test('the modes its record sets, on itself and on a nested instance', async () => {
    const modes = {
      variableModeBySetMap: {
        entries: [{ variableSetID: { guid: guid(40) }, variableModeID: guid(41) }]
      }
    }
    const instance = overriding(5, [[[6], modes]])
    const overrides = await overridesIn([...NESTING, { ...instance, ...modes }])
    expect(overrides).toEqual({
      '': ['variableModes', 'variableModes/1:40'],
      '1:6': ['variableModes', 'variableModes/1:40']
    })
  })

  test('a swap, but not the layers of the component swapped in', async () => {
    const overrides = await overridesIn([
      ...NESTING,
      record(7, 'SYMBOL'),
      record(8, 'INSTANCE', instanceOf(3), guid(7)),
      overriding(5, [[[6], { overriddenSymbolID: guid(7) }]])
    ])
    expect(overrides).toEqual({ '1:6': ['componentId'] })
  })

  test('a swap to a component the file lacks, which names it', async () => {
    const overrides = await overridesIn([
      ...NESTING,
      overriding(5, [[[6], { overriddenSymbolID: guid(70) }]])
    ])
    expect(overrides).toEqual({ '1:6': ['componentId 1:70'] })
  })

  test('nothing for a swap the component made itself', async () => {
    const holder = record(
      8,
      'INSTANCE',
      changed(5, [[[6], { overriddenSymbolID: guid(10) }]]),
      guid(7)
    )
    const layers = await layersOf([
      ...NESTING,
      record(7, 'SYMBOL'),
      holder,
      record(10, 'SYMBOL', {}, INTERNAL_PAGE),
      overriding(7, [])
    ])
    const overrides = new Map(layers.map((layer) => [layer.id, layer.overrides]))
    expect(overrides.get('1:8')).toEqual({ '1:6': ['componentId'] })
    expect(overrides.get(`1:${INSTANCE}`)).toEqual({})
  })

  test('property values it gives a nested instance, and the visibility they set', async () => {
    const [shown, label] = [guid(20), guid(21)]
    const definitions = [
      { id: shown, name: 'Shown', type: 'BOOL', initialValue: { boolValue: true } },
      { id: label, name: 'Label', type: 'TEXT', initialValue: text('Default') }
    ]
    const overrides = await overridesIn([
      record(3, 'SYMBOL', { componentPropDefs: definitions }),
      record(4, 'TEXT', propertyBinding(label, 'TEXT_DATA'), guid(3)),
      record(7, 'RECTANGLE', propertyBinding(shown, 'VISIBLE'), guid(3)),
      record(5, 'SYMBOL'),
      record(6, 'INSTANCE', instanceOf(3), guid(5)),
      overriding(5, [
        [
          [6],
          {
            componentPropAssignments: [
              { defID: shown, value: { boolValue: false } },
              { defID: label, value: text('Mine') }
            ]
          }
        ],
        // A property's value stands over the field an entry sets beside it.
        [[6, 7], { visible: true }]
      ])
    ])
    expect(overrides).toEqual({
      '1:6': ['componentPropertyAssignments/1:20', 'componentPropertyAssignments/1:21'],
      '1:6;1:7': ['visible']
    })
  })

  test("a nested variant's property is the set's, though the file names the variant's copy", async () => {
    const [property, copies] = [guid(20), [guid(21), guid(22)]]
    const definition = { id: property, name: 'Label', type: 'TEXT', initialValue: text('Default') }
    // A frame of variants is a set once it has a variant property.
    const state = { id: guid(23), name: 'State', type: 'VARIANT' }
    const variant = (id: number, copy = copies[0]) =>
      record(
        id,
        'SYMBOL',
        { componentPropDefs: [{ id: copy, parentPropDefId: property }] },
        guid(3)
      )
    const assign = (copy = copies[0]) => ({
      componentPropAssignments: [{ defID: copy, value: text('Mine') }]
    })
    const records = [
      record(
        3,
        'FRAME',
        { isStateGroup: true, componentPropDefs: [state, definition] },
        INTERNAL_PAGE
      ),
      variant(4),
      variant(5, copies[1]),
      record(6, 'SYMBOL'),
      record(7, 'INSTANCE', instanceOf(4), guid(6))
    ]
    const label = 'componentPropertyAssignments/1:20'
    expect(await overridesIn([...records, overriding(6, [[[7], assign()]])])).toEqual({
      '1:7': [label]
    })
    const swapped = { overriddenSymbolID: guid(5), ...assign(copies[1]) }
    expect(await overridesIn([...records, overriding(6, [[[7], swapped]])])).toEqual({
      '1:7': ['componentId', label]
    })
  })

  test('what an instance placed from another instance takes from it', async () => {
    const overrides = await overridesIn([
      ...COMPONENT_WITH_TEXT,
      record(5, 'INSTANCE', changed(3, [[[4], { opacity: 0.5 }]])),
      overriding(5, [])
    ])
    expect(overrides).toEqual({ '1:4': ['opacity'] })
  })
})
