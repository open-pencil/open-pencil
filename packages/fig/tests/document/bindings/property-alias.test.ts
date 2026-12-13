import { expect, test } from 'bun:test'

import { materializeDocument } from '#fig/document/materialize'

import type { NodeChange } from '@open-pencil/kiwi/fig/codec'
import { guid } from '@open-pencil/test-support/fig/guid'

const defID = guid(8)
const under = (id: number) => ({ guid: guid(id), position: '!' })
const assetRef = { key: 'local-string', version: '1:2' }
const alias = { dataType: 'ALIAS', resolvedDataType: 'TEXT_DATA', value: { alias: { assetRef } } }
const blank = { textValue: { characters: '' } }

function placedLabel(assignment: object, nested = false, cycle = false, missing?: string[]) {
  const componentPropAssignments = [{ defID, ...assignment }]
  const records = [
    { guid: guid(1), type: 'CANVAS' },
    {
      guid: guid(2),
      type: 'SYMBOL',
      parentIndex: under(1),
      componentPropDefs: [
        {
          id: defID,
          type: 'TEXT',
          name: 'Title',
          initialValue: { textValue: { characters: 'Default' } }
        }
      ]
    },
    {
      guid: guid(3),
      type: 'TEXT',
      parentIndex: under(2),
      textData: { characters: 'Default' },
      parameterConsumptionMap: {
        entries: [
          {
            variableField: 'TEXT_DATA',
            variableData: { dataType: 'PROP_REF', value: { propRefValue: { defId: defID } } }
          }
        ]
      }
    },
    { guid: guid(4), type: 'SYMBOL', parentIndex: under(1) },
    { guid: guid(5), type: 'INSTANCE', parentIndex: under(4), symbolData: { symbolID: guid(2) } },
    {
      guid: guid(6),
      type: 'INSTANCE',
      parentIndex: under(1),
      name: 'Placed',
      variableModeBySetMap: {
        entries: [{ variableSetID: { guid: guid(11) }, variableModeID: guid(14) }]
      },
      symbolData: nested
        ? {
            symbolID: guid(4),
            symbolOverrides: [{ guidPath: { guids: [guid(5)] }, componentPropAssignments }]
          }
        : { symbolID: guid(2) },
      componentPropAssignments: nested ? undefined : componentPropAssignments
    },
    {
      guid: guid(11),
      type: 'VARIABLE_SET',
      variableSetModes: [
        { id: guid(13), name: 'Light' },
        { id: guid(14), name: 'Dark' }
      ]
    },
    {
      guid: guid(12),
      type: 'VARIABLE',
      variableResolvedType: 'STRING',
      key: assetRef.key,
      version: assetRef.version,
      variableSetID: { guid: guid(11) },
      variableDataValues: {
        entries: [
          { modeID: guid(13), variableData: { dataType: 'STRING', value: { textValue: 'Light' } } },
          {
            modeID: guid(14),
            variableData: cycle
              ? { dataType: 'ALIAS', value: { alias: { guid: guid(12) } } }
              : { dataType: 'STRING', value: { textValue: 'Dark' } }
          }
        ]
      }
    }
  ] as NodeChange[]
  const before = structuredClone(records)
  const { graph } = materializeDocument(
    records,
    [],
    missing ? { onUnresolvedBinding: (issue) => missing.push(issue.key) } : {}
  )
  expect(records).toEqual(before)
  const instance = [...graph.getAllNodes()].find((n) => n.name === 'Placed')
  if (!instance) throw new Error('missing instance')
  const owner = nested ? graph.getChildren(instance.id)[0] : instance
  return graph.getChildren(owner.id)[0]
}

for (const nested of [false, true]) {
  test(`text property alias follows the placement mode (${nested ? 'nested' : 'direct'})`, () => {
    for (const assignment of [{ value: blank, varValue: alias }, { varValue: alias }]) {
      const node = placedLabel(assignment, nested)
      expect(node.text).toBe('Dark')
      expect(node.boundVariables.text).toBeTruthy()
    }
  })
}

test('a nonempty literal is not replaced by a conflicting alias', () => {
  const node = placedLabel({ value: { textValue: { characters: 'Edited' } }, varValue: alias })
  expect(node.text).toBe('Edited')
  expect(node.boundVariables.text).toBeUndefined()
})

test('literal empty text, unresolved aliases and cycles keep the literal fallback', () => {
  expect(placedLabel({ value: blank }).text).toBe('')
  const missing = { ...alias, value: { alias: { assetRef: { key: 'unknown' } } } }
  const assignment = { value: blank, varValue: missing }
  expect(() => placedLabel(assignment)).toThrow('Unresolved binding')
  const diagnostics: string[] = []
  expect(placedLabel(assignment, false, false, diagnostics).text).toBe('')
  expect(diagnostics).toEqual(['unknown'])
  expect(placedLabel({ value: blank, varValue: alias }, false, true).text).toBe('')
})
