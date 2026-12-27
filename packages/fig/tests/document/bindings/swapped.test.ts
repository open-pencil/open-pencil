import { describe, expect, test } from 'bun:test'

import { propertyBinding } from '#fig-tests/helpers/component-props'
import { variableBinding } from '#fig-tests/helpers/swapped-layer'
import type { SymbolData } from '#fig/instance-overrides/types'

import { materializeDocument } from '@open-pencil/fig'
import type { GUID } from '@open-pencil/kiwi/fig'
import type { NodeChange } from '@open-pencil/kiwi/fig/codec'
import { guidToString } from '@open-pencil/kiwi/fig/guid'
import { guid } from '@open-pencil/test-support/fig/guid'

const MODE = guid(9)
const COLLECTION = guid(3)
const NARROW = guid(50)
const WIDE = guid(51)
const VALUE_PROPERTY = guid(90)
const NARROW_WIDTH = 40
const WIDE_WIDTH = 90
const STALE_WIDE_WIDTH = 64
const MARGIN = 10
const CHILD_WIDTH = 10
const STRETCHED_WIDTH = 20

const CONSTRAINTS = ['STRETCH', 'CENTER', 'SCALE', 'MAX'] as const
type Constraint = (typeof CONSTRAINTS)[number]

function laidOutChild(constraint: Constraint, parentWidth: number) {
  if (constraint === 'STRETCH') {
    return { x: parentWidth - MARGIN - STRETCHED_WIDTH, width: STRETCHED_WIDTH }
  }
  if (constraint === 'CENTER') {
    return { x: parentWidth / 2 - CHILD_WIDTH / 2, width: CHILD_WIDTH }
  }
  if (constraint === 'SCALE') {
    return { x: (parentWidth * 13) / WIDE_WIDTH, width: (parentWidth * 7) / WIDE_WIDTH }
  }
  return { x: parentWidth - MARGIN - CHILD_WIDTH, width: CHILD_WIDTH }
}

function widthVariable(id: GUID, width: number): NodeChange {
  return {
    guid: id,
    type: 'VARIABLE',
    name: `width ${width}`,
    variableResolvedType: 'FLOAT',
    variableSetID: { guid: COLLECTION },
    variableDataValues: {
      entries: [{ modeID: MODE, variableData: { dataType: 'FLOAT', value: { floatValue: width } } }]
    }
  }
}

function childOf(parent: GUID, position: string) {
  return { parentIndex: { guid: parent, position } }
}

function constrainedChild(constraint: Constraint, index: number, parentWidth: number): NodeChange {
  const { x, width } = laidOutChild(constraint, parentWidth)
  return {
    guid: guid(22 + index),
    type: 'RECTANGLE',
    name: constraint,
    size: { x: width, y: 24 },
    transform: { m00: 1, m01: 0, m02: x, m10: 0, m11: 1, m12: 0 },
    horizontalConstraint: constraint,
    ...childOf(guid(21), String.fromCharCode(97 + index))
  }
}

type Swap = 'override' | 'property'

function swappedDocument(swap: Swap, wideSavedWidth: number): NodeChange[] {
  const byProperty = swap === 'property'
  const swapReference = byProperty
    ? (propertyBinding(VALUE_PROPERTY, 'OVERRIDDEN_SYMBOL_ID').parameterConsumptionMap?.entries ??
      [])
    : []
  const swappedByOverride: SymbolData & NodeChange['symbolData'] = {
    symbolID: guid(5),
    symbolOverrides: [{ guidPath: { guids: [guid(6)] }, overriddenSymbolID: guid(21) }]
  }
  return [
    { guid: guid(1), type: 'DOCUMENT' },
    { guid: guid(2), type: 'CANVAS', name: 'Page', ...childOf(guid(1), '!') },
    {
      guid: COLLECTION,
      type: 'VARIABLE_SET',
      name: 'Sizes',
      variableSetModes: [{ id: MODE, name: 'Default', sortPosition: 'a' }]
    },
    widthVariable(NARROW, NARROW_WIDTH),
    widthVariable(WIDE, WIDE_WIDTH),
    {
      guid: guid(20),
      type: 'SYMBOL',
      name: 'Narrow',
      size: { x: NARROW_WIDTH, y: 24 },
      ...childOf(guid(2), 'a'),
      parameterConsumptionMap: { entries: [variableBinding('WIDTH', NARROW)] }
    },
    {
      guid: guid(21),
      type: 'SYMBOL',
      name: 'Wide',
      size: { x: wideSavedWidth, y: 24 },
      ...childOf(guid(2), 'b'),
      parameterConsumptionMap: { entries: [variableBinding('WIDTH', WIDE)] }
    },
    ...CONSTRAINTS.map((constraint, index) => constrainedChild(constraint, index, wideSavedWidth)),
    {
      guid: guid(5),
      type: 'SYMBOL',
      name: 'Row',
      size: { x: 200, y: 24 },
      ...childOf(guid(2), 'c'),
      componentPropDefs: byProperty
        ? [
            {
              id: VALUE_PROPERTY,
              name: 'Value',
              type: 'INSTANCE_SWAP',
              initialValue: { guidValue: guid(20) }
            }
          ]
        : []
    },
    {
      guid: guid(6),
      type: 'INSTANCE',
      name: 'Value',
      size: { x: NARROW_WIDTH, y: 24 },
      ...childOf(guid(5), 'a'),
      symbolData: { symbolID: guid(20) },
      parameterConsumptionMap: { entries: [variableBinding('WIDTH', NARROW), ...swapReference] }
    },
    {
      guid: guid(7),
      type: 'INSTANCE',
      name: 'Outer',
      size: { x: 200, y: 24 },
      ...childOf(guid(2), 'd'),
      symbolData: byProperty ? { symbolID: guid(5) } : swappedByOverride,
      componentPropAssignments: byProperty
        ? [{ defID: VALUE_PROPERTY, value: { guidValue: guid(21) } }]
        : []
    }
  ]
}

const roundedFloat = (value: number) => Math.round(value * 1e6) / 1e6

function swappedLayer(swap: Swap, wideSavedWidth: number) {
  const { graph } = materializeDocument(swappedDocument(swap, wideSavedWidth), [], {
    derivedBounds: true
  })
  const outer = [...graph.getAllNodes()].find((node) => node.name === 'Outer')
  const layer = outer && graph.getNode(outer.childIds[0])
  const children = (layer?.childIds ?? []).flatMap((id) => {
    const child = graph.getNode(id)
    if (!child) {
      return []
    }
    const box = { x: roundedFloat(child.x), width: roundedFloat(child.width), flipX: child.flipX }
    return [[child.name, box]]
  })
  return { layer, children: Object.fromEntries(children) }
}

const PLACED_FOR_BOUND_WIDTH = {
  STRETCH: { x: 60, width: STRETCHED_WIDTH, flipX: false },
  CENTER: { x: 40, width: CHILD_WIDTH, flipX: false },
  SCALE: { x: 13, width: 7, flipX: false },
  MAX: { x: WIDE_WIDTH - MARGIN - CHILD_WIDTH, width: CHILD_WIDTH, flipX: false }
}

describe.each(['override', 'property'] as const)('a layer swapped by an outer %s', (swap) => {
  test("sizes from the replacement's bound width", () => {
    const { layer } = swappedLayer(swap, WIDE_WIDTH)
    expect(layer?.width).toBe(WIDE_WIDTH)
    expect(layer?.boundVariables.width).toBe(guidToString(WIDE))
  })

  test('keeps the children where the replacement saved at its bound width has them', () => {
    expect(swappedLayer(swap, WIDE_WIDTH).children).toEqual(PLACED_FOR_BOUND_WIDTH)
  })

  test('places the children by their constraints when the bound width is not the saved one', () => {
    expect(swappedLayer(swap, STALE_WIDE_WIDTH).children).toEqual({
      ...PLACED_FOR_BOUND_WIDTH,
      STRETCH: { x: 34, width: STRETCHED_WIDTH + WIDE_WIDTH - STALE_WIDE_WIDTH, flipX: false }
    })
  })
})
