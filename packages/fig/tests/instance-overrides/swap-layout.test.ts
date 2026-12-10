import { expect, test } from 'bun:test'

import { interpretInstance } from '#fig/instance-overrides/interpret'

import type { NodeChange } from '@open-pencil/kiwi/fig/codec'
import { guid } from '@open-pencil/test-support/fig/guid'

/** A component that holds an instance of Original, which an instance of it swaps to Replacement. */
function swapped(nested: Partial<NodeChange>): NodeChange[] {
  return [
    {
      guid: guid(1),
      type: 'SYMBOL',
      name: 'Original',
      stackMode: 'HORIZONTAL',
      stackPrimaryAlignItems: 'CENTER',
      cornerRadius: 4
    },
    {
      guid: guid(2),
      type: 'SYMBOL',
      name: 'Replacement',
      stackMode: 'VERTICAL',
      stackPrimaryAlignItems: 'MIN',
      cornerRadius: 12
    },
    { guid: guid(3), type: 'SYMBOL', stackMode: 'VERTICAL' },
    {
      guid: guid(4),
      type: 'INSTANCE',
      parentIndex: { guid: guid(3), position: '!' },
      symbolData: { symbolID: guid(1) },
      stackMode: 'HORIZONTAL',
      stackPrimaryAlignItems: 'CENTER',
      cornerRadius: 4,
      stackChildAlignSelf: 'STRETCH',
      ...nested
    },
    {
      guid: guid(5),
      type: 'INSTANCE',
      symbolData: {
        symbolID: guid(3),
        symbolOverrides: [{ guidPath: { guids: [guid(4)] }, overriddenSymbolID: guid(2) }]
      }
    }
  ] as NodeChange[]
}

// Figma shows a swapped instance with its replacement's auto layout and look, except what the
// instance changed itself; how it sits in its parent stays.
test("a swapped instance takes the replacement's fields its record held as the original had them", () => {
  const swap = interpretInstance(swapped({}), '1:5').children[0].properties
  expect(swap.stackMode).toBe('VERTICAL')
  expect(swap.stackPrimaryAlignItems).toBe('MIN')
  expect(swap.cornerRadius).toBe(12)
  expect(swap.stackChildAlignSelf).toBe('STRETCH')
})

test('a swapped instance keeps the fields its record changed from the original', () => {
  const swap = interpretInstance(swapped({ cornerRadius: 6 }), '1:5').children[0].properties
  expect(swap.cornerRadius).toBe(6)
  expect(swap.stackMode).toBe('VERTICAL')
})

test("a swapped instance drops the variable bindings its record held as the original's", () => {
  const binding = {
    entries: [
      {
        variableField: 'STACK_PADDING_LEFT',
        variableData: { dataType: 'ALIAS', value: { alias: { guid: guid(9) } } }
      }
    ]
  }
  const changes = swapped({ parameterConsumptionMap: binding })
  const original = changes.find((change) => change.name === 'Original')
  if (!original) throw new Error('original')
  original.parameterConsumptionMap = binding
  const swap = interpretInstance(changes, '1:5').children[0].properties
  expect(swap.parameterConsumptionMap?.entries ?? []).toEqual([])
})
