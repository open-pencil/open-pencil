import { describe, expect, test } from 'bun:test'

import { combinedSet } from '#fig-tests/helpers/combined-set'
import { propertyBinding } from '#fig-tests/helpers/component-props'
import {
  instanceOf,
  INTERNAL_PAGE,
  layersOf,
  record
} from '#fig-tests/helpers/scene-graph-crate/documents'
import { recordFieldValues } from '#fig-tests/helpers/schema-values'
import { FIGMA_RAW_NODE_FIELD_KEYS } from '#fig/node-change/index'

import type { NodeChange } from '@open-pencil/kiwi/fig/codec'
import { guid } from '@open-pencil/test-support/fig/guid'

/** A file without this record, so whatever names it names nothing. */
const MISSING = 99

const at = (...path: number[]) => ({ guidPath: { guids: path.map((id) => guid(id)) } })
const text = (characters: string) => ({ textValue: { characters } })

/** What both readers say each layer keeps of its record, by the layer's id. */
async function sourcesIn(records: NodeChange[], blobs?: readonly Uint8Array[]) {
  const layers = await layersOf(records, blobs)
  const sources = new Map(layers.map(({ id, source }) => [id, source]))
  return (id: string) => {
    const source = sources.get(id)
    if (!source) throw new Error(`No layer ${id}`)
    return source
  }
}

describe('the scene graph crate keeps what the reader keeps of each record', () => {
  test('a whole record outside components, and only layout, order, and scale inside', async () => {
    const fields: Partial<NodeChange> = {
      stackMode: 'HORIZONTAL',
      stackSpacing: 4,
      size: { x: 10, y: 20 },
      blendMode: 'MULTIPLY'
    }
    const kept = await sourcesIn([
      record(3, 'FRAME', fields),
      record(4, 'SYMBOL', fields),
      record(5, 'FRAME', fields, guid(4), 'k'),
      record(6, 'INSTANCE', instanceOf(4, { uniformScaleFactor: 2 }))
    ])
    expect(kept('1:3')).toMatchObject({
      format: 'fig',
      id: '1:3',
      fig: { rawSize: { x: 10, y: 20 }, rawNodeFields: { blendMode: 'MULTIPLY' } }
    })
    for (const id of ['1:4', '1:5', 'I1:6;1:5'])
      expect(kept(id)).toMatchObject({
        format: null,
        id: null,
        fig: { rawSize: null, rawNodeFields: {}, layout: { stackMode: 'HORIZONTAL' } }
      })
    expect(kept('I1:6;1:5').orderKey).toBe('k')
    expect(kept('1:6').fig.uniformScaleFactor).toBe(2)
  })

  test('every field the reader keeps as saved', async () => {
    const fields = {
      ...recordFieldValues(FIGMA_RAW_NODE_FIELD_KEYS),
      textData: { characters: 'a' },
      ...propertyBinding(guid(MISSING), 'VISIBLE')
    }
    const kept = await sourcesIn([record(3, 'FRAME', fields)])
    expect(Object.keys(kept('1:3').fig.rawNodeFields).sort()).toEqual(
      [...FIGMA_RAW_NODE_FIELD_KEYS].sort()
    )
  })

  test('no number that means nothing, though Figma saves NaN and Infinity where they do', async () => {
    const kept = await sourcesIn([
      record(3, 'FRAME', {
        strokeWeight: Number.NaN,
        miterLimit: 4,
        stackSpacing: Number.POSITIVE_INFINITY,
        stackCounterSpacing: Number.NaN,
        maxSize: { value: { x: 200, y: Number.POSITIVE_INFINITY } }
      })
    ])
    const { rawNodeFields, layout } = kept('1:3').fig
    expect(rawNodeFields).toMatchObject({ miterLimit: 4, maxSize: { value: { x: 200, y: null } } })
    expect(rawNodeFields).not.toHaveProperty('strokeWeight')
    expect(layout).toEqual({ stackCounterSpacing: null })
  })

  test('the blobs a record names', async () => {
    const outline = { commandsBlob: 1, windingRule: 'NONZERO', styleID: 0 }
    const kept = await sourcesIn(
      [record(3, 'VECTOR', { fillGeometry: [outline] })],
      [new Uint8Array([9]), new Uint8Array([0])]
    )
    expect(kept('1:3').fig.rawNodeFields.fillGeometry).toMatchObject([{ commandsBlob: 1 }])
  })

  test('a component the file lacks, but not what is changed on the instance itself', async () => {
    const lost: Partial<NodeChange> = {
      ...instanceOf(MISSING, {
        symbolOverrides: [
          { ...at(MISSING), opacity: 0.5 },
          { ...at(98), opacity: 0.25 },
          { ...at(98, 97), opacity: 0.75 }
        ]
      }),
      derivedSymbolData: [{ ...at(MISSING), size: { x: 1, y: 1 } }],
      componentPropAssignments: [{ defID: guid(96), value: text('Mine') }]
    }
    const kept = await sourcesIn([
      record(3, 'INSTANCE', lost),
      record(4, 'SYMBOL'),
      record(5, 'INSTANCE', lost, guid(4)),
      record(6, 'INSTANCE', instanceOf(4))
    ])
    const inside = { symbolOverrides: [{ opacity: 0.25 }, { opacity: 0.75 }] }
    for (const id of ['1:3', '1:5']) {
      expect(kept(id).fig.rawNodeFields).toMatchObject({
        symbolData: inside,
        componentPropAssignments: [{ value: text('Mine') }]
      })
      expect(kept(id).fig.rawNodeFields).not.toHaveProperty('derivedSymbolData')
    }
    expect(kept('I1:6;1:5').fig.rawNodeFields).toEqual({})
  })

  test("a variant's own icon the file lacks, not the set's default it differs from", async () => {
    const kept = await sourcesIn(
      combinedSet().map((saved) =>
        saved.guid?.localID === 54 ? { ...saved, ...instanceOf(MISSING) } : saved
      )
    )
    expect(kept('1:54').fig.rawNodeFields).toEqual({ symbolData: { symbolID: guid(MISSING) } })
    expect(kept('1:44').fig.rawNodeFields).toEqual({})
    expect(kept('I1:70;1:54').fig.rawNodeFields).toEqual({})
  })

  test("a variant's copies of its set's properties", async () => {
    const kept = await sourcesIn([
      record(3, 'FRAME', {
        isStateGroup: true,
        componentPropDefs: [
          { id: guid(20), name: 'State', type: 'VARIANT', initialValue: text('A') },
          { id: guid(21), name: 'Label', type: 'TEXT', initialValue: text('Hi') }
        ]
      }),
      record(
        4,
        'SYMBOL',
        {
          name: 'State=A',
          componentPropDefs: [
            { id: guid(31), parentPropDefId: guid(21) },
            { id: guid(30), parentPropDefId: guid(20) },
            { id: guid(31), parentPropDefId: guid(21) }
          ]
        },
        guid(3)
      )
    ])
    expect(kept('1:4').fig.rawNodeFields.componentPropDefs).toEqual([
      { id: guid(31), parentPropDefId: guid(21), keptBy: '1:4' },
      { id: guid(30), parentPropDefId: guid(20), keptBy: '1:4' }
    ])
  })

  test("defaults written as variable data, a copy's own over the one it copies", async () => {
    const written = (textValue: string) => ({ varValue: { value: { textValue } } })
    const layers = await layersOf([
      record(3, 'FRAME', {
        componentPropDefs: [
          { id: guid(20), name: 'Label', type: 'TEXT', initialValue: text('Hi') },
          { id: guid(21), name: 'Title', type: 'TEXT', ...written('Title') }
        ]
      }),
      record(
        4,
        'SYMBOL',
        {
          componentPropDefs: [
            { id: guid(30), parentPropDefId: guid(20), ...written('Own') },
            { id: guid(31), parentPropDefId: guid(21) }
          ]
        },
        guid(3)
      )
    ])
    const component = layers.find(({ id }) => id === '1:4')
    expect(component?.componentPropertyDefinitions).toMatchObject([
      { name: 'Label', defaultValue: 'Own' },
      { name: 'Title', defaultValue: 'Title' }
    ])
  })

  test('slot content none of its layers shows', async () => {
    const [slot, other] = [guid(20), guid(21)]
    const filled = (component: number): Partial<NodeChange> => ({
      ...instanceOf(component),
      componentPropAssignments: [
        { defID: slot, varValue: { value: { slotContentIdValue: { guid: guid(10) } } } },
        { defID: other, varValue: { value: { slotContentIdValue: { guid: guid(11) } } } },
        { defID: guid(22), value: text('Not a slot') }
      ]
    })
    const kept = await sourcesIn([
      record(3, 'SYMBOL', {
        componentPropDefs: [
          { id: slot, name: 'Content', type: 'SLOT' },
          { id: other, name: 'Gone', type: 'SLOT' }
        ]
      }),
      record(4, 'FRAME', propertyBinding(slot, 'SLOT_CONTENT_ID'), guid(3)),
      record(5, 'INSTANCE', filled(3)),
      // The first slot's content is a frame with no layers, which it still shows.
      record(10, 'FRAME', { isSlotContent: true }, INTERNAL_PAGE),
      record(11, 'FRAME', { isSlotContent: true }, INTERNAL_PAGE),
      record(12, 'TEXT', {}, guid(11)),
      record(13, 'SYMBOL'),
      record(14, 'INSTANCE', filled(3), guid(13)),
      record(15, 'INSTANCE', instanceOf(13))
    ])
    for (const id of ['1:5', '1:14'])
      expect(kept(id).fig.hiddenSlotAssignments).toMatchObject([{ defID: other }])
    expect(kept('I1:15;1:14').fig.hiddenSlotAssignments).toEqual([])
  })

  test('the entries binding a layer to a variable the file lacks', async () => {
    const bound = (field: string, variable: number) => ({
      variableField: field,
      variableData: { dataType: 'ALIAS', value: { alias: { guid: guid(variable) } } }
    })
    const changed = (entries: object[]) => ({ parameterConsumptionMap: { entries } })
    const kept = await sourcesIn([
      record(3, 'SYMBOL'),
      // The component's own binding is no change the instance makes.
      record(4, 'RECTANGLE', changed([bound('WIDTH', MISSING)]), guid(3)),
      record(5, 'INSTANCE', {
        ...instanceOf(3, {
          symbolOverrides: [
            { ...at(4), ...changed([bound('OPACITY', MISSING), bound('CORNER_RADIUS', 40)]) }
          ]
        })
      }),
      record(41, 'VARIABLE_SET', { name: 'Set', variableSetModes: [{ id: guid(42), name: 'M' }] }),
      record(40, 'VARIABLE', {
        name: 'Radius',
        variableSetID: { guid: guid(41) },
        variableResolvedType: 'FLOAT',
        variableDataValues: {
          entries: [
            { modeID: guid(42), variableData: { dataType: 'FLOAT', value: { floatValue: 2 } } }
          ]
        }
      })
    ])
    expect(kept('I1:5;1:4').fig.rawNodeFields).toMatchObject({
      parameterConsumptionMap: { entries: [{ variableField: 'OPACITY' }] }
    })
  })
})
