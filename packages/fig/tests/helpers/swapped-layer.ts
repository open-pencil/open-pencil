import { propertyBinding } from '#fig-tests/helpers/component-props'

import type { GUID } from '@open-pencil/kiwi/fig'
import type {
  NodeChange,
  VariableAliasValue,
  VariableConsumptionEntry
} from '@open-pencil/kiwi/fig/codec'
import { guid } from '@open-pencil/test-support/fig/guid'

export const NARROW_WIDTH = guid(50)
export const WIDE_WIDTH = guid(51)
export const DIMMED = guid(52)
const VALUE_PROPERTY = guid(90)

export const OUTER_INSTANCE_ID = '1:5'

export function aliasBinding(field: string, alias: VariableAliasValue): VariableConsumptionEntry {
  return {
    variableField: field,
    variableData: { value: { alias }, dataType: 'ALIAS', resolvedDataType: 'FLOAT' }
  }
}

export function variableBinding(field: string, variable: GUID): VariableConsumptionEntry {
  return aliasBinding(field, { guid: variable })
}

export type Swap = 'override' | 'property'

export interface SwappedLayerBindings {
  replaced: VariableConsumptionEntry[]
  replacement: VariableConsumptionEntry[]
  placed: VariableConsumptionEntry[]
}

const DEFAULT_BINDINGS: SwappedLayerBindings = {
  replaced: [variableBinding('WIDTH', NARROW_WIDTH)],
  replacement: [variableBinding('WIDTH', WIDE_WIDTH)],
  placed: [variableBinding('WIDTH', NARROW_WIDTH), variableBinding('OPACITY', DIMMED)]
}

/**
 * A page holding a narrow and a wide component, a row component that places the narrow one, and
 * an instance of the row that swaps the placed layer for the wide one.
 */
export function swappedLayerRecords(
  swap: Swap,
  bindings: Partial<SwappedLayerBindings> = {}
): NodeChange[] {
  const { replaced, replacement, placed } = { ...DEFAULT_BINDINGS, ...bindings }
  const byProperty = swap === 'property'
  const onPage = (position: string) => ({ parentIndex: { guid: guid(10), position } })
  const swapReference = byProperty
    ? (propertyBinding(VALUE_PROPERTY, 'OVERRIDDEN_SYMBOL_ID').parameterConsumptionMap?.entries ??
      [])
    : []
  return [
    { guid: guid(0), type: 'DOCUMENT' },
    { guid: guid(10), type: 'CANVAS', parentIndex: { guid: guid(0), position: '!' } },
    {
      guid: guid(1),
      type: 'SYMBOL',
      name: 'Narrow',
      ...onPage('!'),
      size: { x: 32, y: 24 },
      parameterConsumptionMap: { entries: replaced }
    },
    {
      guid: guid(2),
      type: 'SYMBOL',
      name: 'Wide',
      ...onPage('"'),
      size: { x: 64, y: 24 },
      parameterConsumptionMap: { entries: replacement }
    },
    {
      guid: guid(6),
      type: 'RECTANGLE',
      name: 'Fill',
      parentIndex: { guid: guid(2), position: '!' },
      size: { x: 48, y: 16 },
      transform: { m00: 1, m01: 0, m02: 8, m10: 0, m11: 1, m12: 4 },
      horizontalConstraint: 'STRETCH'
    },
    {
      guid: guid(3),
      type: 'SYMBOL',
      name: 'Row',
      ...onPage('#'),
      size: { x: 200, y: 24 },
      componentPropDefs: [
        { id: VALUE_PROPERTY, type: 'INSTANCE_SWAP', initialValue: { guidValue: guid(1) } }
      ]
    },
    {
      guid: guid(4),
      type: 'INSTANCE',
      name: 'Value',
      parentIndex: { guid: guid(3), position: '!' },
      symbolData: { symbolID: guid(1) },
      size: { x: 32, y: 20 },
      parameterConsumptionMap: { entries: [...placed, ...swapReference] },
      componentPropRefs: [{ defID: VALUE_PROPERTY, componentPropNodeField: 'OVERRIDDEN_SYMBOL_ID' }]
    },
    {
      guid: guid(5),
      type: 'INSTANCE',
      ...onPage('$'),
      symbolData: {
        symbolID: guid(3),
        symbolOverrides: byProperty
          ? []
          : [{ guidPath: { guids: [guid(4)] }, overriddenSymbolID: guid(2) }]
      },
      componentPropAssignments: byProperty
        ? [{ defID: VALUE_PROPERTY, value: { guidValue: guid(2) } }]
        : []
    }
  ] as NodeChange[]
}
