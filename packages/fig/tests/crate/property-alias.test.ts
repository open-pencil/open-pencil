import { expect, test } from 'bun:test'

import { openWithCrate, readFieldsWithBoth } from '#fig-tests/helpers/fig-crate'
import { figArchiveOf } from '#fig-tests/helpers/fig-fixtures'
import {
  bindingDifferences,
  readBindingsWithCrate,
  readerBindings
} from '#fig-tests/helpers/scene-graph-crate/bindings'

import type { GUID } from '@open-pencil/kiwi/fig'
import type {
  AssetRef,
  NodeChange,
  VariableAliasValue,
  VariableDataEntry
} from '@open-pencil/kiwi/fig/codec'
import { guid } from '@open-pencil/test-support/fig/guid'

const [
  document,
  page,
  label,
  caption,
  wrapper,
  nested,
  property,
  collection,
  light,
  dark,
  token,
  cycle
] = Array.from({ length: 12 }, (_, id) => guid(100 + id))
const assetRef = { key: 'caption', version: 'latest' }
const missing = { key: 'caption', version: 'missing' }
const under = (id: GUID) => ({ guid: id, position: '!' })
const blank = { textValue: { characters: '' } }
const derivedTextData = {
  layoutSize: { x: 7, y: 1 },
  glyphs: [{ position: { x: 0, y: 1 }, fontSize: 1, advance: 1, firstCharacter: 0 }]
}
const alias = (reference: VariableAliasValue): VariableDataEntry => ({
  dataType: 'ALIAS',
  resolvedDataType: 'TEXT_DATA',
  value: { alias: reference }
})

const cases = [
  {
    name: 'direct asset',
    assignment: { value: blank, varValue: alias({ assetRef }) },
    saved: '',
    resolved: 'Night'
  },
  {
    name: 'nested asset',
    nested: true,
    assignment: { varValue: alias({ assetRef }) },
    saved: 'Example',
    resolved: 'Night'
  },
  {
    name: 'direct GUID wins',
    assignment: { varValue: alias({ guid: token, assetRef: missing }) },
    saved: 'Example',
    resolved: 'Night'
  },
  {
    name: 'nested GUID in default mode',
    nested: true,
    defaultMode: true,
    assignment: { value: blank, varValue: alias({ guid: token }) },
    saved: '',
    resolved: 'Day'
  },
  {
    name: 'missing asset with fallback',
    assignment: { value: blank, varValue: alias({ assetRef: missing }) },
    saved: ''
  },
  {
    name: 'missing asset without fallback',
    assignment: { varValue: alias({ assetRef: missing }) },
    saved: 'Example'
  },
  {
    name: 'missing GUID',
    assignment: { value: blank, varValue: alias({ guid: guid(300) }) },
    saved: ''
  },
  {
    name: 'variable cycle',
    assignment: { value: blank, varValue: alias({ guid: cycle }) },
    saved: ''
  },
  {
    name: 'authored text wins',
    assignment: {
      value: { textValue: { characters: 'Edited' } },
      varValue: alias({ assetRef })
    },
    saved: 'Edited'
  },
  { name: 'intentional blank', assignment: { value: blank }, saved: '' }
]

function records(duplicatePublication = false): NodeChange[] {
  const placements = cases.map((entry, i) => {
    const componentPropAssignments = [{ defID: property, ...entry.assignment }]
    return {
      guid: guid(200 + i),
      type: 'INSTANCE',
      parentIndex: under(page),
      name: entry.name,
      variableModeBySetMap: entry.defaultMode
        ? undefined
        : { entries: [{ variableSetID: { guid: collection }, variableModeID: dark }] },
      symbolData: entry.nested
        ? {
            symbolID: wrapper,
            symbolOverrides: [{ guidPath: { guids: [nested] }, componentPropAssignments }]
          }
        : { symbolID: label },
      componentPropAssignments: entry.nested ? undefined : componentPropAssignments
    }
  })
  const variable = (id: GUID, values: VariableDataEntry[], key?: AssetRef): NodeChange => ({
    guid: id,
    type: 'VARIABLE',
    ...key,
    variableResolvedType: 'STRING',
    variableSetID: { guid: collection },
    variableDataValues: {
      entries: values.map((variableData, i) => ({
        modeID: i === 0 ? light : dark,
        variableData
      }))
    }
  })
  // An outer alias assignment claims the text even without a literal fallback.
  const innerPlacement = {
    symbolID: label,
    symbolOverrides: [{ guidPath: { guids: [caption] }, textData: { characters: 'Inner edit' } }]
  }
  return [
    { guid: document, type: 'DOCUMENT' },
    { guid: page, type: 'CANVAS', parentIndex: under(document) },
    {
      guid: label,
      type: 'SYMBOL',
      parentIndex: under(page),
      componentPropDefs: [
        { id: property, type: 'TEXT', initialValue: { textValue: { characters: 'Example' } } }
      ]
    },
    {
      guid: caption,
      type: 'TEXT',
      name: 'Caption',
      parentIndex: under(label),
      textData: { characters: 'Example' },
      derivedTextData,
      parameterConsumptionMap: {
        entries: [
          {
            variableField: 'TEXT_DATA',
            variableData: { dataType: 'PROP_REF', value: { propRefValue: { defId: property } } }
          }
        ]
      }
    },
    { guid: wrapper, type: 'SYMBOL', parentIndex: under(page) },
    {
      guid: nested,
      type: 'INSTANCE',
      parentIndex: under(wrapper),
      symbolData: innerPlacement
    },
    ...placements,
    {
      guid: collection,
      type: 'VARIABLE_SET',
      variableSetModes: [
        { id: light, name: 'Day' },
        { id: dark, name: 'Night' }
      ]
    },
    variable(
      token,
      ['Day', 'Night'].map((textValue) => ({ dataType: 'STRING', value: { textValue } })),
      assetRef
    ),
    ...(duplicatePublication
      ? [variable(guid(112), [{ dataType: 'STRING', value: { textValue: 'Duplicate' } }], assetRef)]
      : []),
    variable(
      cycle,
      [light, dark].map(() => ({
        dataType: 'ALIAS',
        resolvedDataType: 'STRING',
        value: { alias: { guid: cycle } }
      }))
    )
  ]
}

test('text property aliases preserve saved fields and resolve in the placed occurrence', async () => {
  const file = new Uint8Array(await figArchiveOf(records()))
  const [fields] = await readFieldsWithBoth(file)
  expect(fields.differences).toEqual([])

  const crate = await openWithCrate(file)
  const expansion = crate.expand(0)
  const rust = await readBindingsWithCrate(file)
  expect(bindingDifferences(readerBindings(file), rust).differences).toEqual([])

  let placed = rust.pages[0].layers.findIndex((layer) => layer.name === cases[0].name)
  expect(placed).toBeGreaterThan(0)
  for (const entry of cases) {
    expect(rust.pages[0].layers[placed].name).toBe(entry.name)
    const at = placed + (entry.nested ? 2 : 1)
    expect(expansion.occurrences[at].depth).toBe(entry.nested ? 3 : 2)
    const [effective] = crate.properties(0, at, 1)
    expect(effective).toMatchObject({ textData: { characters: entry.saved } })
    if (entry.saved === 'Example') {
      expect(effective).toMatchObject({ derivedTextData })
    } else {
      expect(effective).not.toHaveProperty('derivedTextData')
    }
    expect(rust.pages[0].layers[at].values.text).toBe(entry.resolved)
    placed = at + 1
  }
})

test('the first publication of an exact asset version supplies the assignment GUID', async () => {
  const file = new Uint8Array(await figArchiveOf(records(true)))
  const [fields] = await readFieldsWithBoth(file)
  expect(fields.differences).toEqual([])
  const crate = await openWithCrate(file)
  const [label] = crate.properties('1:200', 1, 1)
  expect(label).toMatchObject({
    parameterConsumptionMap: {
      entries: [{ variableData: { value: { alias: { guid: token } } } }]
    }
  })
})
