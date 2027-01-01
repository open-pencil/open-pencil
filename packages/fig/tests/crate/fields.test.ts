import { describe, test } from 'bun:test'

import { propertyBinding } from '#fig-tests/helpers/component-props'
import { expectSameFields, readFieldsWithBoth } from '#fig-tests/helpers/fig-crate'
import { figArchiveOf } from '#fig-tests/helpers/fig-fixtures'
import {
  NESTED_SCALE_OUTER,
  nestedScaledText
} from '#fig-tests/helpers/instance-overrides/nested-scale'
import { parseFigBuffer } from '#fig/archive/index'
import { symbolDataOf, type SymbolOverride } from '#fig/instance-overrides/types'
import { isEqual } from 'es-toolkit'

import type { GUID } from '@open-pencil/kiwi/fig'
import type { NodeChange } from '@open-pencil/kiwi/fig/codec'
import { guidToString } from '@open-pencil/kiwi/fig/guid'
import { readFixtureArrayBuffer, readFixtureBytes } from '@open-pencil/test-support/paths'

const FIXTURES = [
  'gold-preview.fig',
  'slots.fig',
  'variable-override-precedence.fig',
  'circle-text.fig'
]

/** Layers enough that preparing each one inside the last would exhaust the crate's stack. */
const CHAIN = 5000

/** The unset GUID, which an instance claims to clear a style or a collection's mode with. */
const UNSET: GUID = { sessionID: 0xffffffff, localID: 0xffffffff }

/** Both readers' fields for a fixture whose records `edit` changed first. */
async function fieldsAfter(fixture: string, edit: (records: NodeChange[]) => void) {
  const records = parseFigBuffer(readFixtureArrayBuffer(fixture)).nodeChanges
  edit(records)
  return readFieldsWithBoth(new Uint8Array(await figArchiveOf(records)))
}

/** Lookups over one document's records. */
function documentOf(records: NodeChange[]) {
  const byId = new Map(
    records.flatMap((record) => (record.guid ? [[guidToString(record.guid), record] as const] : []))
  )
  const parent = (record: NodeChange) =>
    record.parentIndex?.guid && byId.get(guidToString(record.parentIndex.guid))
  /** The component a layer belongs to: its nearest component ancestor. */
  const componentOf = (record: NodeChange): NodeChange | undefined => {
    for (let at = parent(record); at; at = parent(at)) if (at.type === 'SYMBOL') return at
    return undefined
  }
  const instancesOf = (component: NodeChange) =>
    records.filter(
      (record) =>
        record.type === 'INSTANCE' &&
        record.symbolData?.symbolID &&
        component.guid &&
        guidToString(record.symbolData.symbolID) === guidToString(component.guid)
    )
  const addOverride = (instance: NodeChange, override: SymbolOverride) => {
    const data = symbolDataOf(instance)
    if (!data) throw new Error('An instance without symbol data')
    data.symbolOverrides = [...(data.symbolOverrides ?? []), override]
  }
  /** An instance inside a component, and an instance of that component placed on a page. */
  const nested = (): { inner: NodeChange & { guid: GUID }; outer: NodeChange } => {
    for (const inner of records) {
      const holder = inner.type === 'INSTANCE' && inner.guid ? componentOf(inner) : undefined
      const outer = holder && instancesOf(holder).find((instance) => !componentOf(instance))
      if (outer && inner.guid) return { inner: { ...inner, guid: inner.guid }, outer }
    }
    throw new Error('No component holds an instance and is placed on a page')
  }
  return { componentOf, instancesOf, addOverride, nested }
}

/**
 * A freeform component placed on a page, its first three sized layers, and its instance there
 * with the saved layout of its layers dropped, so the instance's constraints place them.
 */
function placedFreeformComponent(records: NodeChange[]) {
  const { componentOf, instancesOf } = documentOf(records)
  const parentOf = (record: NodeChange) =>
    record.parentIndex?.guid && guidToString(record.parentIndex.guid)
  for (const component of records) {
    const { guid, size, stackMode } = component
    if (component.type !== 'SYMBOL' || !guid || !size || (stackMode && stackMode !== 'NONE')) {
      continue
    }
    const id = guidToString(guid)
    const layers = records.filter((record) => parentOf(record) === id && record.size)
    const instance = instancesOf(component).find((candidate) => !componentOf(candidate))
    if (layers.length < 3 || !instance) {
      continue
    }
    instance.derivedSymbolData = undefined
    return { size, layers: layers.slice(0, 3), instance }
  }
  throw new Error('gold-preview.fig places no freeform component with three layers')
}

/** The definition a layer's field binds through its parameter map. */
function boundDefinition(record: NodeChange, field: string): GUID | undefined {
  const entry = record.parameterConsumptionMap?.entries?.find(
    (candidate) =>
      candidate.variableField === field && candidate.variableData?.dataType === 'PROP_REF'
  )
  return entry?.variableData?.value?.propRefValue?.defId
}

/**
 * A layer whose visibility a property binds, an instance of its component inside another
 * component, and an instance of that one placed on a page, which can assign the property.
 */
function boundVisibleLayerNesting(records: NodeChange[]) {
  const { componentOf, instancesOf, addOverride } = documentOf(records)
  for (const layer of records) {
    const definition = boundDefinition(layer, 'VISIBLE')
    const component = definition && componentOf(layer)
    if (!definition || !component || !layer.guid) continue
    for (const inner of instancesOf(component)) {
      const holder = componentOf(inner)
      const outer = holder && instancesOf(holder).find((instance) => !componentOf(instance))
      if (!outer || !inner.guid) continue
      const innerGuid = inner.guid
      const showLayerFrom = (owner: NodeChange) =>
        addOverride(owner, {
          guidPath: { guids: [innerGuid] },
          componentPropAssignments: [{ defID: definition, value: { boolValue: true } }]
        })
      return { layer: layer.guid, inner, innerGuid, outer, showLayerFrom, addOverride }
    }
  }
  throw new Error('gold-preview.fig nests no instance whose layer binds a visible property')
}

/** Gives a component placed on a page a text property that a text in it binds. */
function bindPlacedText(records: NodeChange[], initial: string) {
  const { componentOf, instancesOf } = documentOf(records)
  for (const text of records) {
    const component = text.type === 'TEXT' ? componentOf(text) : undefined
    const instance =
      component && instancesOf(component).find((candidate) => !componentOf(candidate))
    if (!text.guid || !component || !instance) continue
    const definition: GUID = { sessionID: 7, localID: 7 }
    component.componentPropDefs = [
      ...((component.componentPropDefs ?? []) as object[]),
      {
        id: definition,
        name: 'Label',
        type: 'TEXT',
        initialValue: { textValue: { characters: initial } }
      }
    ] as NodeChange['componentPropDefs']
    text.parameterConsumptionMap = {
      entries: [
        ...(text.parameterConsumptionMap?.entries ?? []),
        ...(propertyBinding(definition, 'TEXT_DATA').parameterConsumptionMap?.entries ?? [])
      ]
    }
    return { text: text.guid, instance, definition }
  }
  throw new Error('gold-preview.fig places no component holding text')
}

describe('field values from the Rust reader', () => {
  for (const name of FIXTURES) {
    test(`match the TypeScript reader's on every layer of ${name}`, async () => {
      expectSameFields(await readFieldsWithBoth(readFixtureBytes(name)))
    })
  }

  test("keep a scaled instance's own size limits as its record saves them", async () => {
    const records = nestedScaledText({ fontSize: 10, letterSpacing: 1, lineHeight: 12 }, 1, 2)
    const placed = records.find((record) => record.guid === NESTED_SCALE_OUTER)
    if (!placed) throw new Error('No placed instance')
    Object.assign(placed, {
      minSize: { value: { x: 80, y: 40 } },
      maxSize: { value: { x: 900, y: 600 } }
    })
    expectSameFields(await readFieldsWithBoth(new Uint8Array(await figArchiveOf(records))))
  })

  test("scale a text's lengths at float32 through nested instances", async () => {
    const records = nestedScaledText(
      { fontSize: 12, letterSpacing: 1.1, lineHeight: 18 },
      1.37,
      1.6
    )
    expectSameFields(await readFieldsWithBoth(new Uint8Array(await figArchiveOf(records))))
  })

  test("keep a locked aspect ratio when an instance's size moves its layers", async () => {
    const pages = await fieldsAfter('gold-preview.fig', (records) => {
      const { size, layers, instance } = placedFreeformComponent(records)
      const [wide, tall, stretched] = layers
      Object.assign(wide, {
        horizontalConstraint: 'STRETCH',
        verticalConstraint: 'CENTER',
        targetAspectRatio: { value: { x: 3, y: 2 } }
      })
      Object.assign(tall, {
        horizontalConstraint: 'MAX',
        verticalConstraint: 'SCALE',
        targetAspectRatio: { value: { x: 1, y: 2 } }
      })
      Object.assign(stretched, { horizontalConstraint: 'STRETCH', verticalConstraint: 'STRETCH' })
      instance.size = { x: size.x + 41.5, y: size.y + 17.25 }
    })
    expectSameFields(pages)
  })

  test("leave a group's aspect ratio unlocked when an instance's size moves its layers", async () => {
    const pages = await fieldsAfter('gold-preview.fig', (records) => {
      const { size, layers, instance } = placedFreeformComponent(records)
      const [group, framed, autoLayout] = layers
      const locked = {
        horizontalConstraint: 'CENTER',
        verticalConstraint: 'SCALE',
        targetAspectRatio: { value: { x: 1, y: 1 } }
      } as const
      Object.assign(group, { ...locked, type: 'GROUP' })
      Object.assign(framed, { ...locked, type: 'FRAME', resizeToFit: true, stackMode: 'NONE' })
      Object.assign(autoLayout, {
        ...locked,
        type: 'FRAME',
        resizeToFit: true,
        stackMode: 'HORIZONTAL'
      })
      instance.size = { x: size.x, y: size.y * 2 }
    })
    expectSameFields(pages)
  })

  test('turn a layer over when an instance squeezes Left & right past zero', async () => {
    const pages = await fieldsAfter('gold-preview.fig', (records) => {
      const { layers, instance } = placedFreeformComponent(records)
      for (const layer of layers) {
        Object.assign(layer, { horizontalConstraint: 'STRETCH', verticalConstraint: 'STRETCH' })
      }
      instance.size = { x: 1, y: 1 }
    })
    expectSameFields(pages)
  })

  test("take an outer instance's assignment over an inner instance's explicit value", async () => {
    const pages = await fieldsAfter('gold-preview.fig', (records) => {
      const { layer, inner, outer, showLayerFrom, addOverride } = boundVisibleLayerNesting(records)
      addOverride(inner, { guidPath: { guids: [layer] }, visible: false })
      showLayerFrom(outer)
    })
    expectSameFields(pages)
  })

  test("take an instance's assignment over its own explicit value on the bound layer", async () => {
    const pages = await fieldsAfter('gold-preview.fig', (records) => {
      const { layer, innerGuid, outer, showLayerFrom, addOverride } =
        boundVisibleLayerNesting(records)
      addOverride(outer, { guidPath: { guids: [innerGuid, layer] }, visible: false })
      showLayerFrom(outer)
    })
    expectSameFields(pages)
  })

  test('name the component a swap chooses though the file lacks it', async () => {
    const pages = await fieldsAfter('gold-preview.fig', (records) => {
      const { addOverride, nested } = documentOf(records)
      const { inner, outer } = nested()
      addOverride(outer, {
        guidPath: { guids: [inner.guid] },
        overriddenSymbolID: { sessionID: 999, localID: 999 }
      })
    })
    expectSameFields(pages)
  })

  test("name an instance swapped to an instance by that instance's name", async () => {
    const pages = await fieldsAfter('gold-preview.fig', (records) => {
      const { addOverride, nested, componentOf } = documentOf(records)
      const { inner, outer } = nested()
      const set = records.find((record) => record.isStateGroup === true && record.guid)
      const replacement = records.find(
        (record) =>
          record.type === 'INSTANCE' &&
          !componentOf(record) &&
          record.guid &&
          record !== outer &&
          record.name !== set?.name
      )
      if (!set?.guid || !replacement?.guid || !replacement.parentIndex)
        throw new Error('gold-preview.fig lacks a variant set or a placed instance')
      // An instance kept under a variant set stands in for the inner instance's component.
      replacement.parentIndex = { ...replacement.parentIndex, guid: set.guid }
      addOverride(outer, {
        guidPath: { guids: [inner.guid] },
        overriddenSymbolID: replacement.guid
      })
    })
    expectSameFields(pages)
  })

  test("name an instance swapped to a variant of an unnamed set by the variant's name", async () => {
    const pages = await fieldsAfter('gold-preview.fig', (records) => {
      const { addOverride, nested } = documentOf(records)
      const { inner, outer } = nested()
      const sets = records.filter((record) => record.isStateGroup === true && record.guid)
      const variant = records.find(
        (record) =>
          record.type === 'SYMBOL' &&
          record.guid &&
          record.name &&
          sets.some(
            (set) =>
              set.guid &&
              record.parentIndex?.guid &&
              guidToString(set.guid) === guidToString(record.parentIndex.guid)
          ) &&
          guidToString(record.guid) !==
            (inner.symbolData?.symbolID && guidToString(inner.symbolData.symbolID))
      )
      const set = sets.find(
        (candidate) =>
          candidate.guid &&
          variant?.parentIndex?.guid &&
          guidToString(candidate.guid) === guidToString(variant.parentIndex.guid)
      )
      if (!variant?.guid || !set) throw new Error('gold-preview.fig lacks a named variant')
      delete set.name
      addOverride(outer, { guidPath: { guids: [inner.guid] }, overriddenSymbolID: variant.guid })
    })
    expectSameFields(pages)
  })

  test('keep the text a property binds when a scaled instance restores its own fields', async () => {
    const pages = await fieldsAfter('gold-preview.fig', (records) => {
      const { componentOf, nested } = documentOf(records)
      const { inner } = nested()
      const record = records.find((candidate) => candidate.guid === inner.guid)
      const holder = record && componentOf(record)
      const data = record && symbolDataOf(record)
      if (!record || !holder || !data) throw new Error('The nested instance is gone')
      const id: GUID = { sessionID: 7, localID: 8 }
      holder.componentPropDefs = [
        ...((holder.componentPropDefs ?? []) as object[]),
        { id, name: 'Label', type: 'TEXT', initialValue: { textValue: { characters: 'Bound' } } }
      ] as NodeChange['componentPropDefs']
      // A scaled instance saving text of its own that a property of its component binds.
      data.uniformScaleFactor = 2
      record.textData = { characters: 'Saved' }
      record.parameterConsumptionMap = {
        entries: [
          {
            variableField: 'TEXT_DATA',
            variableData: { dataType: 'PROP_REF', value: { propRefValue: { defId: id } } }
          }
        ]
      }
    })
    expectSameFields(pages)
  })

  test("drop a collection's mode an instance clears", async () => {
    const pages = await fieldsAfter('gold-preview.fig', (records) => {
      const { componentOf } = documentOf(records)
      const instance = records.find((record) => record.type === 'INSTANCE' && !componentOf(record))
      if (!instance) throw new Error('gold-preview.fig places no instance on a page')
      instance.variableModeBySetMap = {
        entries: [{ variableSetID: { guid: { sessionID: 7, localID: 7 } } }]
      }
    })
    expectSameFields(pages)
  })

  test('write a text property default into the text it binds', async () => {
    const pages = await fieldsAfter('gold-preview.fig', (records) => {
      bindPlacedText(records, 'Edited')
    })
    expectSameFields(pages)
  })

  test("take an instance's text assignment over its own explicit text", async () => {
    const pages = await fieldsAfter('gold-preview.fig', (records) => {
      const { text, instance, definition } = bindPlacedText(records, 'Default')
      instance.componentPropAssignments = [
        { defID: definition, value: { textValue: { characters: 'Assigned' } } }
      ] as NodeChange['componentPropAssignments']
      documentOf(records).addOverride(instance, {
        guidPath: { guids: [text] },
        textData: { characters: 'Claimed' }
      })
    })
    expectSameFields(pages)
  })

  test("give a text's ranges, a vector's regions, and a text style's left-out decoration their styles", async () => {
    const pages = await fieldsAfter('gold-preview.fig', (records) => {
      const { componentOf } = documentOf(records)
      const style = (kind: string) =>
        records.find(
          (record) => record.styleType === kind && (kind !== 'TEXT' || record.type === 'TEXT')
        )
      const fill = style('FILL')
      const text = style('TEXT')
      const placed = (type: string) =>
        records.find(
          (record) =>
            record.type === type && !record.styleType && !componentOf(record) && record.guid
        )
      const label = placed('TEXT')
      const vector = placed('VECTOR')
      if (
        !fill?.guid ||
        !text?.guid ||
        text.textDecoration ||
        !label?.textData ||
        !vector?.vectorData
      )
        throw new Error(
          'gold-preview.fig lacks a fill style, a plain text style, a text, or a vector'
        )
      // A range and a region naming the fill style, and a decorated text taking the text style.
      label.textData.styleOverrideTable = [{ styleID: 1, styleIdForFill: { guid: fill.guid } }]
      label.textDecoration = 'UNDERLINE'
      label.styleIdForText = { guid: text.guid }
      Object.assign(vector.vectorData, {
        styleOverrideTable: [{ styleID: 1, styleIdForFill: { guid: fill.guid } }]
      })
    })
    expectSameFields(pages)
  })

  test("keep a style's own fields though its record names another style", async () => {
    const pages = await fieldsAfter('gold-preview.fig', (records) => {
      const { componentOf } = documentOf(records)
      const fills = records.filter((record) => record.styleType === 'FILL' && record.guid)
      const [own, other] = fills.filter(
        (fill, at) =>
          fill.fillPaints &&
          fills.findIndex((candidate) => isEqual(candidate.fillPaints, fill.fillPaints)) === at
      )
      const layer = records.find(
        (record) =>
          record.type === 'FRAME' && !record.styleType && !componentOf(record) && record.guid
      )
      if (!own?.guid || !other?.guid || !layer)
        throw new Error('gold-preview.fig lacks two fill styles with their own paints, or a frame')
      own.styleIdForFill = { guid: other.guid }
      layer.styleIdForFill = { guid: own.guid }
    })
    expectSameFields(pages)
  })

  test('take no style from a long chain of layers naming the next as their fill style', async () => {
    const pages = await fieldsAfter('gold-preview.fig', (records) => {
      const { componentOf } = documentOf(records)
      const frame = records.find(
        (record) =>
          record.type === 'FRAME' && !record.styleType && !componentOf(record) && record.guid
      )
      if (!frame?.parentIndex) throw new Error('gold-preview.fig places no frame on a page')
      for (let at = 0; at < CHAIN; at++) {
        const guid = { sessionID: 77, localID: at + 1 }
        const next = { sessionID: 77, localID: at + 2 }
        const parentIndex = { ...frame.parentIndex, position: `~${at}` }
        records.push({
          ...structuredClone(frame),
          guid,
          parentIndex,
          styleIdForFill: { guid: next }
        })
      }
    })
    expectSameFields(pages)
  })

  test('detach layers and claims from deleted styles, a text taking its style bindings', async () => {
    const pages = await fieldsAfter('gold-preview.fig', (records) => {
      const { addOverride, nested, componentOf } = documentOf(records)
      const fill = records.find((record) => record.styleType === 'FILL' && record.fillPaints)
      const text = records.find((record) => record.styleType === 'TEXT' && record.type === 'TEXT')
      const size = records.find(
        (record) => record.type === 'VARIABLE' && record.variableResolvedType === 'FLOAT'
      )
      const label = records.find(
        (record) => record.type === 'TEXT' && !record.styleType && !componentOf(record)
      )
      if (!fill?.guid || !text?.guid || !size?.guid || !label)
        throw new Error('gold-preview.fig lacks a fill style, a text style, a number, or a text')
      fill.isSoftDeleted = true
      text.isSoftDeleted = true
      text.parameterConsumptionMap = {
        entries: [
          {
            variableField: 'FONT_SIZE',
            variableData: {
              dataType: 'ALIAS',
              resolvedDataType: 'FLOAT',
              value: { alias: { guid: size.guid } }
            }
          }
        ]
      }
      label.styleIdForText = { guid: text.guid }
      label.styleIdForFill = { guid: fill.guid }
      const { inner, outer } = nested()
      addOverride(outer, { guidPath: { guids: [inner.guid] }, styleIdForFill: { guid: fill.guid } })
    })
    expectSameFields(pages)
  })

  test("give a transition's library variables their records", async () => {
    const pages = await fieldsAfter('gold-preview.fig', (records) => {
      const { componentOf } = documentOf(records)
      const variable = records.find(
        (record) => record.type === 'VARIABLE' && record.key && record.version
      )
      const layer = records.find(
        (record) => record.type === 'FRAME' && !componentOf(record) && record.guid
      )
      if (!variable?.key || !layer)
        throw new Error('gold-preview.fig lacks a published variable or a frame')
      const alias = {
        dataType: 'ALIAS' as const,
        value: { alias: { assetRef: { key: variable.key, version: variable.version } } }
      }
      layer.prototypeInteractions = [
        {
          event: { transitionTimeoutVar: alias },
          actions: [{ transitionDurationVar: alias, easingVar: alias }]
        }
      ]
    })
    expectSameFields(pages)
  })

  test('complete a claim clearing a style from the record of the instance that claims it', async () => {
    const pages = await fieldsAfter('gold-preview.fig', (records) => {
      const { componentOf } = documentOf(records)
      const placed = records.filter((record) => record.type === 'INSTANCE' && !componentOf(record))
      const [outer, inner] = placed
      const innerData = inner && symbolDataOf(inner)
      if (!outer?.symbolData || !inner?.guid || !innerData?.symbolID)
        throw new Error('gold-preview.fig places fewer than two instances')
      // The outer instance expands the inner one, whose root claim clears its fill style.
      outer.symbolData.symbolID = inner.guid
      outer.fillPaints = undefined
      outer.styleIdForFill = undefined
      inner.fillPaints = [
        { type: 'SOLID', color: { r: 1, g: 0, b: 0, a: 1 }, opacity: 1, visible: true }
      ]
      innerData.symbolOverrides = [
        ...(innerData.symbolOverrides ?? []),
        { guidPath: { guids: [innerData.symbolID] }, styleIdForFill: { guid: UNSET } }
      ]
    })
    expectSameFields(pages)
  })

  test("complete a claim clearing a text style with the layer's own text fields", async () => {
    const pages = await fieldsAfter('gold-preview.fig', (records) => {
      const { componentOf, instancesOf, addOverride } = documentOf(records)
      for (const text of records) {
        const component = text.type === 'TEXT' && componentOf(text)
        const instance = component && instancesOf(component).find((at) => !componentOf(at))
        if (!instance || !text.guid) continue
        addOverride(instance, { guidPath: { guids: [text.guid] }, styleIdForText: { guid: UNSET } })
        return
      }
      throw new Error('gold-preview.fig places no component holding text')
    })
    expectSameFields(pages)
  })
})
