import { expect, test } from 'bun:test'

import { materializeDocument } from '#fig/document/materialize'
import { materializeVariableResources } from '#fig/document/variables'

import { parseFigBuffer } from '@open-pencil/fig'
import type { NodeChange, VariableDataEntry } from '@open-pencil/kiwi/fig/codec'
import { SceneGraph } from '@open-pencil/scene-graph'
import { guid } from '@open-pencil/test-support/fig/guid'
import { readFixtureArrayBuffer } from '@open-pencil/test-support/paths'

function resources(operand: VariableDataEntry): NodeChange[] {
  return [
    { guid: guid(3), type: 'VARIABLE_SET', variableSetModes: [{ id: guid(10), name: 'Default' }] },
    {
      guid: guid(4),
      type: 'VARIABLE',
      variableResolvedType: 'FLOAT',
      variableSetID: { guid: guid(3) },
      variableDataValues: {
        entries: [
          {
            modeID: guid(10),
            variableData: {
              dataType: 'EXPRESSION',
              resolvedDataType: 'FLOAT',
              value: {
                expressionValue: {
                  expressionFunction: 'ADDITION',
                  expressionArguments: [operand, { dataType: 'FLOAT', value: { floatValue: 2 } }]
                }
              }
            }
          }
        ]
      }
    }
  ]
}

test('FIG formulas preserve valid operands and report incompatible definitions without coercion', () => {
  const { graph } = materializeDocument(resources({ dataType: 'FLOAT', value: { floatValue: 3 } }))
  expect(graph.resolveVariable('1:4')).toBe(5)
  const operands: VariableDataEntry[] = [
    { dataType: 'BOOLEAN', value: { boolValue: true } },
    { dataType: 'FLOAT', value: { floatValue: Infinity } },
    {
      dataType: 'EXPRESSION',
      resolvedDataType: 'BOOLEAN',
      value: {
        expressionValue: {
          expressionFunction: 'NOT',
          expressionArguments: [{ dataType: 'BOOLEAN', value: { boolValue: false } }]
        }
      }
    }
  ]
  for (const operand of operands) {
    const reported: NodeChange[] = []
    const { graph: invalid } = materializeDocument(resources(operand), [], {
      onUnsupportedResource: (node) => reported.push(node)
    })
    expect(invalid.variables.size).toBe(0)
    expect(reported).toEqual([resources(operand)[1]])
  }
})

function collectionWithModes(modes: NonNullable<NodeChange['variableSetModes']>): NodeChange[] {
  return [{ guid: guid(3), type: 'VARIABLE_SET', variableSetModes: modes }]
}

function listedModes(changes: NodeChange[]) {
  const collection = materializeDocument(changes).graph.variableCollections.get('1:3')
  if (!collection) {
    throw new Error('Missing collection')
  }
  return {
    names: collection.modes.map((mode) => mode.name),
    defaultModeId: collection.defaultModeId
  }
}

test('a collection lists its modes by sort position and defaults to the first listed', () => {
  const listed = listedModes(
    collectionWithModes([
      { id: guid(10), name: 'A', sortPosition: 'b' },
      { id: guid(11), name: 'B', sortPosition: 'a' }
    ])
  )
  expect(listed).toEqual({ names: ['B', 'A'], defaultModeId: '1:11' })
})

test('modes without a sort position follow the positioned ones in saved order', () => {
  const listed = listedModes(
    collectionWithModes([
      { id: guid(10), name: 'A' },
      { id: guid(11), name: 'B', sortPosition: 'b' },
      { id: guid(12), name: 'C', sortPosition: 'a' },
      { id: guid(13), name: 'D' }
    ])
  )
  expect(listed).toEqual({ names: ['C', 'B', 'A', 'D'], defaultModeId: '1:12' })
})

test('modes sharing a sort position keep their saved order', () => {
  const listed = listedModes(
    collectionWithModes([
      { id: guid(10), name: 'A', sortPosition: 'a' },
      { id: guid(11), name: 'B', sortPosition: 'a' }
    ])
  )
  expect(listed).toEqual({ names: ['A', 'B'], defaultModeId: '1:10' })
})

test('a saved collection lists its modes in the order Figma shows them', () => {
  const { nodeChanges } = parseFigBuffer(readFixtureArrayBuffer('gold-preview.fig'))
  const graph = new SceneGraph()
  materializeVariableResources(graph, nodeChanges, { onUnsupported: () => undefined })
  const tokens = [...graph.variableCollections.values()].find((c) => c.name === 'Tokens')
  expect(tokens?.modes.map((mode) => mode.name)).toEqual([
    'Default',
    'Default (Dark)',
    'Harvest',
    'Harvest (Dark)',
    'Retro',
    'Retro (Dark)'
  ])
})

/** A COLOR variable composed from `color` and `opacity`, as Figma saves `COMPOSE_COLOR`. */
function composedColor(
  id: number,
  mode: number,
  color: VariableDataEntry,
  opacity: VariableDataEntry
): NodeChange {
  return {
    guid: guid(id),
    type: 'VARIABLE',
    variableResolvedType: 'COLOR',
    variableSetID: { guid: guid(3) },
    variableDataValues: {
      entries: [
        {
          modeID: guid(mode),
          variableData: {
            dataType: 'EXPRESSION',
            resolvedDataType: 'COLOR',
            value: {
              expressionValue: {
                expressionFunction: 'COMPOSE_COLOR',
                expressionArguments: [color, opacity]
              }
            }
          }
        }
      ]
    }
  }
}

const aliasOf = (id: number, type: 'COLOR' | 'FLOAT'): VariableDataEntry => ({
  dataType: 'ALIAS',
  resolvedDataType: type,
  value: { alias: { guid: guid(id) } }
})

test('a composed color follows its color and opacity variables, each in the modes of its own collection', () => {
  const day = { r: 1, g: 0, b: 0, a: 1 }
  const night = { r: 0, g: 0, b: 1, a: 1 }
  const { graph } = materializeDocument([
    {
      guid: guid(3),
      type: 'VARIABLE_SET',
      variableSetModes: [
        { id: guid(10), name: 'Day' },
        { id: guid(11), name: 'Night' }
      ]
    },
    {
      guid: guid(5),
      type: 'VARIABLE_SET',
      variableSetModes: [
        { id: guid(20), name: 'Soft' },
        { id: guid(21), name: 'Strong' }
      ]
    },
    {
      guid: guid(6),
      type: 'VARIABLE',
      variableResolvedType: 'COLOR',
      variableSetID: { guid: guid(3) },
      variableDataValues: {
        entries: [
          { modeID: guid(10), variableData: { dataType: 'COLOR', value: { colorValue: day } } },
          { modeID: guid(11), variableData: { dataType: 'COLOR', value: { colorValue: night } } }
        ]
      }
    },
    {
      guid: guid(7),
      type: 'VARIABLE',
      variableResolvedType: 'FLOAT',
      variableSetID: { guid: guid(5) },
      variableDataValues: {
        entries: [
          { modeID: guid(20), variableData: { dataType: 'FLOAT', value: { floatValue: 20 } } },
          { modeID: guid(21), variableData: { dataType: 'FLOAT', value: { floatValue: 80 } } }
        ]
      }
    },
    composedColor(8, 10, aliasOf(6, 'COLOR'), aliasOf(7, 'FLOAT')),
    composedColor(
      9,
      10,
      { dataType: 'COLOR', value: { colorValue: { r: 0, g: 1, b: 0, a: 1 } } },
      { dataType: 'FLOAT', value: { floatValue: 150 } }
    )
  ])
  // The opacity collection stays in its default mode while the colors are in Night.
  expect(graph.resolveVariable('1:8')).toEqual({ ...day, a: 0.2 })
  expect(graph.resolveVariable('1:8', '1:11')).toEqual({ ...night, a: 0.2 })
  // An opacity is a percentage, held between none and all of the color.
  expect(graph.resolveVariable('1:9')).toEqual({ r: 0, g: 1, b: 0, a: 1 })
})

function colorVariableWithModes(modeIds: number[]): NodeChange[] {
  return [
    { guid: guid(3), type: 'VARIABLE_SET', variableSetModes: [{ id: guid(10), name: 'Light' }] },
    {
      guid: guid(4),
      type: 'VARIABLE',
      name: 'white',
      variableResolvedType: 'COLOR',
      variableSetID: { guid: guid(3) },
      variableDataValues: {
        entries: modeIds.map((modeId) => ({
          modeID: guid(modeId),
          variableData: {
            dataType: 'COLOR',
            value: { colorValue: { r: 1, g: 1, b: 1, a: modeId === 10 ? 1 : 0.5 } }
          }
        }))
      }
    }
  ]
}

test('a value left behind for a deleted mode is ignored, as Figma does', () => {
  const { graph } = materializeDocument(colorVariableWithModes([10, 99]))
  const variable = graph.variables.get('1:4')
  expect(variable?.valuesByMode).toEqual({ '1:10': { r: 1, g: 1, b: 1, a: 1 } })
})

test('a variable with values only for deleted modes is still reported', () => {
  const reported: NodeChange[] = []
  const { graph } = materializeDocument(colorVariableWithModes([99]), [], {
    onUnsupportedResource: (node) => reported.push(node)
  })
  expect(graph.variables.size).toBe(0)
  expect(reported).toEqual([colorVariableWithModes([99])[1]])
})
