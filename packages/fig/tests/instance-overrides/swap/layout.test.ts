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

test('a swapped instance keeps a value a property binding gives it, even the original value', () => {
  const changes = swapped({
    visible: true,
    componentPropRefs: [{ defID: guid(80), componentPropNodeField: 'VISIBLE' }]
  })
  for (const change of changes) {
    if (change.name === 'Original') change.visible = true
    if (change.name === 'Replacement') change.visible = false
  }
  const holder = changes.find((change) => change.guid?.localID === 3)
  if (!holder) throw new Error('holder')
  holder.componentPropDefs = [
    { id: guid(80), name: 'Shown', type: 'BOOL', initialValue: { boolValue: true } }
  ] as NodeChange['componentPropDefs']
  expect(interpretInstance(changes, '1:5').children[0].properties.visible).toBe(true)
})

test("a swapped instance scales the replacement's bound padding by the replacement's expression", () => {
  const padding = (multiplier: number, variable: number) => ({
    entries: [
      {
        variableField: 'STACK_PADDING_LEFT',
        variableData: {
          dataType: 'EXPRESSION',
          value: {
            expressionValue: {
              expressionFunction: 'MULTIPLY',
              expressionArguments: [
                { dataType: 'ALIAS', value: { alias: { guid: guid(variable) } } },
                { dataType: 'FLOAT', value: { floatValue: multiplier } }
              ]
            }
          }
        }
      }
    ]
  })
  const changes = swapped({ parameterConsumptionMap: padding(2, 9) })
  for (const change of changes) {
    if (change.name === 'Original') change.parameterConsumptionMap = padding(2, 9)
    if (change.name === 'Replacement') change.parameterConsumptionMap = padding(3, 10)
  }
  const swap = interpretInstance(changes, '1:5').children[0]
  expect(swap.variableBindingScales?.paddingLeft).toBe(3)
})

test('a scaled swapped instance keeps a length its record saved in placed units', () => {
  const symbolData = { symbolID: guid(1), uniformScaleFactor: 2 }
  const scaled = swapped({ cornerRadius: 4, symbolData })
  expect(interpretInstance(scaled, '1:5').children[0].properties.cornerRadius).toBe(4)
})

const shadow = (radius: number): NodeChange['effects'] => [
  {
    type: 'DROP_SHADOW',
    visible: true,
    radius,
    color: { r: 0, g: 0, b: 0, a: 0.25 },
    offset: { x: 0, y: 2 }
  }
]

test('a swapped instance keeps the values of a style its record changed, even equal ones', () => {
  const changes = swapped({
    styleIdForEffect: { guid: guid(71) },
    effects: shadow(4)
  } as Partial<NodeChange>)
  for (const change of changes) {
    if (change.name === 'Original')
      Object.assign(change, { styleIdForEffect: { guid: guid(70) }, effects: shadow(4) })
    if (change.name === 'Replacement') change.effects = shadow(16)
  }
  const swap = interpretInstance(changes, '1:5').children[0].properties
  expect(swap.styleIdForEffect).toEqual({ guid: guid(71) })
  expect(swap.effects?.[0]?.radius).toBe(4)
})

test('a swapped instance keeps the value a variable binding of its own falls back to', () => {
  const binding = {
    entries: [
      {
        variableField: 'CORNER_RADIUS',
        variableData: { dataType: 'ALIAS', value: { alias: { guid: guid(9) } } }
      }
    ]
  }
  const swap = interpretInstance(
    swapped({ parameterConsumptionMap: binding } as Partial<NodeChange>),
    '1:5'
  ).children[0].properties
  expect(swap.cornerRadius).toBe(4)
})
