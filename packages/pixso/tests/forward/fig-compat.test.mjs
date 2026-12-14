import { expect, test } from 'bun:test'

import {
  materializeComponentReferences,
  materializeComponentValues
} from '#pixso/forward/fig-compat.mjs'

const guid = { sessionID: 1, localID: 2 }
const literals = [
  ['BOOLEAN', { boolValue: false }, { boolValue: false }],
  ['TEXT_DATA', { textDataValue: { characters: '' } }, { textValue: { characters: '' } }],
  ['SYMBOL_ID', { symbolIdValue: { guid } }, { guidValue: guid }]
]

test.each(literals)(
  'materializes a single %s literal without mutating its modern value',
  (type, value, legacy) => {
    const assignment = { varValue: { dataType: type, value } }
    const nodeChanges = [{ componentPropAssignments: [assignment] }]
    expect(materializeComponentValues({ nodeChanges }).changedValues).toBe(1)
    expect(assignment.value).toEqual(legacy)
    expect(assignment.varValue.value).toBe(value)
  }
)

test.each(literals)(
  'rejects a %s literal with a competing expression before installing legacy values',
  (type, value) => {
    const good = { varValue: { dataType: 'BOOLEAN', value: { boolValue: true } } }
    const mixed = { varValue: { dataType: type, value: { ...value, expressionValue: {} } } }
    const message = { nodeChanges: [{ componentPropAssignments: [good, mixed] }] }
    const before = structuredClone(message)
    expect(() => materializeComponentValues(message)).toThrow('Competing FIG component value arms')
    expect(message).toEqual(before)
  }
)

test('does not install a literal for aliases, or overwrite an explicit legacy value', () => {
  const alias = {
    varValue: { dataType: 'ALIAS', resolvedDataType: 'BOOLEAN', value: { alias: { guid } } }
  }
  const existing = {
    initialValue: { boolValue: false },
    varValue: { dataType: 'BOOLEAN', value: { boolValue: true } }
  }
  const message = { nodeChanges: [{ componentPropDefs: [alias, existing] }] }
  const before = structuredClone(message)
  expect(materializeComponentValues(message).changedValues).toBe(0)
  expect(message).toEqual(before)
})

const visibility = { defID: guid, componentPropNodeField: 'VISIBLE' }
const reference = {
  variableField: 'VISIBLE',
  variableData: {
    dataType: 'PROP_REF',
    resolvedDataType: 'BOOLEAN',
    value: { propRefValue: { defId: guid } }
  }
}

test('modern component references replace legacy bindings and the latest explicit unbind wins', () => {
  const node = { parameterConsumptionMap: { entries: [reference] } }
  const message = { nodeChanges: [node] }
  expect(materializeComponentReferences(message).changedValues).toBe(1)
  expect(node.componentPropRefs).toEqual([visibility])
  expect(materializeComponentReferences(message).changedValues).toBe(0)
  node.parameterConsumptionMap.entries.push({ variableField: 'VISIBLE' })
  expect(materializeComponentReferences(message).changedValues).toBe(1)
  expect(node.componentPropRefs).toEqual([])
})

test('a direct string alias stays a variable binding only when both maps agree', () => {
  const entry = {
    variableField: 'TEXT_DATA',
    variableData: { dataType: 'ALIAS', resolvedDataType: 'STRING', value: { alias: { guid } } }
  }
  const text = {
    guid: { sessionID: 1, localID: 3 },
    type: 'TEXT',
    parameterConsumptionMap: { entries: [entry] },
    variableConsumptionMap: { entries: [structuredClone(entry)] }
  }
  const variable = { guid, type: 'VARIABLE', phase: 'CREATED', variableResolvedType: 'STRING' }
  const message = { nodeChanges: [variable, text] }
  expect(materializeComponentReferences(message).changedValues).toBe(0)
  expect(text.componentPropRefs).toBeUndefined()
  text.variableConsumptionMap.entries = []
  expect(() => materializeComponentReferences(message)).toThrow(
    'Unsupported modern component property reference'
  )
})

test('an ambiguous modern reference prevents any pending reference or unbind writes', () => {
  const first = {
    componentPropRefs: [visibility],
    parameterConsumptionMap: { entries: [{ variableField: 'VISIBLE' }] }
  }
  const bad = structuredClone(reference)
  bad.variableData.value.alias = { guid }
  const message = { nodeChanges: [first, { parameterConsumptionMap: { entries: [bad] } }] }
  const before = structuredClone(message)
  expect(() => materializeComponentReferences(message)).toThrow(
    'Unsupported modern component property reference'
  )
  expect(message).toEqual(before)
})
