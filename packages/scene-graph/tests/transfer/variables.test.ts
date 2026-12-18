import { expect, test } from 'bun:test'

import type { Variable, VariableCollection } from '@open-pencil/scene-graph'
import { prepareVariableTransfer } from '@open-pencil/scene-graph/transfer'

const collections: VariableCollection[] = [
  {
    id: 'set',
    name: 'Tokens',
    modes: [{ modeId: 'mode', name: 'Default' }],
    defaultModeId: 'mode',
    variableIds: ['color', 'alias']
  }
]
const variables: Variable[] = [
  {
    id: 'color',
    collectionId: 'set',
    name: 'color',
    type: 'COLOR',
    description: '',
    hiddenFromPublishing: false,
    valuesByMode: { mode: { r: 1, g: 0, b: 0, a: 1 } }
  },
  {
    id: 'alias',
    collectionId: 'set',
    name: 'alias',
    type: 'COLOR',
    description: '',
    hiddenFromPublishing: false,
    valuesByMode: { mode: { aliasId: 'color' } }
  }
]
const references = () => ({
  variables: new Map([
    ['color', 'new-color'],
    ['alias', 'new-alias']
  ]),
  collections: new Map([['set', 'new-set']]),
  modes: new Map([['mode', 'new-mode']])
})

test('variable transfer remaps resource membership, modes, and aliases with isolated values', () => {
  const before = structuredClone({ variables, collections })
  const prepared = prepareVariableTransfer(variables, collections, references())
  expect(prepared.collections[0]).toMatchObject({
    id: 'new-set',
    defaultModeId: 'new-mode',
    variableIds: ['new-color', 'new-alias']
  })
  expect(prepared.variables[1]).toMatchObject({
    id: 'new-alias',
    collectionId: 'new-set',
    valuesByMode: { 'new-mode': { aliasId: 'new-color' } }
  })
  expect(prepared.variables[0].valuesByMode['new-mode']).not.toBe(variables[0].valuesByMode.mode)
  prepared.collections[0].modes[0].name = 'Changed'
  expect({ variables, collections }).toEqual(before)
})

test('variable transfer rejects missing references and target collisions before mutation', () => {
  const invalidMode = structuredClone(variables)
  invalidMode[0].valuesByMode = { other: 12 }
  expect(() => prepareVariableTransfer(invalidMode, collections, references())).toThrow(
    'Unknown mode'
  )
  expect(() =>
    prepareVariableTransfer([...variables, variables[0]], collections, references())
  ).toThrow('Duplicate source')
  const missing = references()
  missing.variables.delete('color')
  expect(() => prepareVariableTransfer(variables, collections, missing)).toThrow(
    'Missing variable transfer mapping'
  )
  const collision = references()
  collision.variables.set('alias', 'new-color')
  expect(() => prepareVariableTransfer(variables, collections, collision)).toThrow(
    'Colliding variable'
  )
})

test('variable transfer leaves unresolved what an unread expression names outside the copy', () => {
  const unread: Variable = {
    ...structuredClone(variables[0]),
    id: 'unread',
    valuesByMode: {
      mode: {
        expression: 'UNSUPPORTED',
        function: 'PAINT_TO_COLOR',
        value: {},
        references: ['paint', 'color', null],
        modes: []
      }
    }
  }
  const transfer = references()
  transfer.variables.set('unread', 'new-unread')
  const listed = structuredClone(collections)
  listed[0].variableIds.push('unread')
  const prepared = prepareVariableTransfer([...variables, unread], listed, transfer)
  expect(prepared.variables[2].valuesByMode['new-mode']).toMatchObject({
    references: [null, 'new-color', null]
  })
})

test('variable transfer carries a deleted variable its collection no longer lists', () => {
  const deleted: Variable = { ...structuredClone(variables[0]), id: 'gone', deleted: true }
  const transfer = references()
  transfer.variables.set('gone', 'new-gone')
  const prepared = prepareVariableTransfer([...variables, deleted], collections, transfer)
  expect(prepared.collections[0].variableIds).toEqual(['new-color', 'new-alias'])
  expect(prepared.variables[2]).toMatchObject({
    id: 'new-gone',
    collectionId: 'new-set',
    deleted: true
  })

  const listed = structuredClone(collections)
  listed[0].variableIds.push('gone')
  expect(() => prepareVariableTransfer([...variables, deleted], listed, transfer)).toThrow(
    'Deleted variable gone listed'
  )
})
