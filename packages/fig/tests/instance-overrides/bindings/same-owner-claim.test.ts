import { expect, test } from 'bun:test'

import { interpretInstance } from '#fig/instance-overrides/interpret'
import type { ComponentPropAssignment, SymbolOverride } from '#fig/instance-overrides/types'

import type { NodeChange } from '@open-pencil/kiwi/fig/codec'
import { guid } from '@open-pencil/test-support/fig/guid'

const SHOWN = guid(90)
const TEXT = guid(91)
const CARD = guid(1)
const MARK = guid(3)
const LABEL = guid(4)
const ROW = guid(20)
const NESTED_CARD = guid(21)
const PLACED_ROW = guid(30)

interface Contributions {
  rowAssigns?: boolean
  rowClaims?: boolean
  nestedAssigns?: boolean
  nestedClaims?: boolean
}

function shownAssignment(value: boolean): ComponentPropAssignment[] {
  return [{ defID: SHOWN, value: { boolValue: value } }]
}

function rowOverrides({ rowAssigns, rowClaims }: Contributions): SymbolOverride[] {
  const overrides: SymbolOverride[] = []
  if (rowAssigns !== undefined) {
    overrides.push({
      guidPath: { guids: [NESTED_CARD] },
      componentPropAssignments: shownAssignment(rowAssigns)
    })
  }
  if (rowClaims !== undefined) {
    overrides.push({ guidPath: { guids: [NESTED_CARD, MARK] }, visible: rowClaims })
  }
  return overrides
}

function nestedCard({ nestedAssigns, nestedClaims }: Contributions): NodeChange {
  const overrides: SymbolOverride[] =
    nestedClaims === undefined ? [] : [{ guidPath: { guids: [MARK] }, visible: nestedClaims }]
  return {
    guid: NESTED_CARD,
    type: 'INSTANCE',
    parentIndex: { guid: ROW, position: '!' },
    symbolData: { symbolID: CARD, symbolOverrides: overrides },
    ...(nestedAssigns === undefined
      ? {}
      : { componentPropAssignments: shownAssignment(nestedAssigns) })
  } as NodeChange
}

function markVisibility(contributions: Contributions): boolean | undefined {
  const changes = [
    {
      guid: CARD,
      type: 'SYMBOL',
      componentPropDefs: [
        { id: SHOWN, name: 'Shown', type: 'BOOL', initialValue: { boolValue: true } }
      ]
    },
    { guid: guid(2), type: 'FRAME', parentIndex: { guid: CARD, position: '!' } },
    {
      guid: MARK,
      type: 'RECTANGLE',
      parentIndex: { guid: guid(2), position: '!' },
      componentPropRefs: [{ defID: SHOWN, componentPropNodeField: 'VISIBLE' }]
    },
    { guid: ROW, type: 'SYMBOL' },
    nestedCard(contributions),
    {
      guid: PLACED_ROW,
      type: 'INSTANCE',
      symbolData: { symbolID: ROW, symbolOverrides: rowOverrides(contributions) }
    }
  ] as NodeChange[]
  const [card] = interpretInstance(changes, '1:30').children
  return card.children[0].children[0].properties.visible
}

function labelText(overrides: SymbolOverride[]): string | undefined {
  const changes = [
    {
      guid: CARD,
      type: 'SYMBOL',
      componentPropDefs: [
        { id: TEXT, name: 'Text', type: 'TEXT', initialValue: { textValue: 'Default' } }
      ]
    },
    {
      guid: LABEL,
      type: 'TEXT',
      parentIndex: { guid: CARD, position: '!' },
      textData: { characters: 'Default' },
      componentPropRefs: [{ defID: TEXT, componentPropNodeField: 'TEXT_DATA' }]
    },
    {
      guid: PLACED_ROW,
      type: 'INSTANCE',
      symbolData: { symbolID: CARD, symbolOverrides: overrides },
      componentPropAssignments: [{ defID: TEXT, value: { textValue: 'Assigned' } }]
    }
  ] as NodeChange[]
  return interpretInstance(changes, '1:30').children[0].properties.textData?.characters
}

test('takes an instance text assignment over its own text claim', () => {
  expect(labelText([{ guidPath: { guids: [LABEL] }, textData: { characters: 'Claimed' } }])).toBe(
    'Assigned'
  )
})

test.each([
  [
    'shows a layer its owner assigns shown though the same owner hides it',
    { rowAssigns: true, rowClaims: false },
    true
  ],
  [
    'hides a layer its owner assigns hidden though the same owner shows it',
    { rowAssigns: false, rowClaims: true },
    false
  ],
  ['keeps a hidden claim when no owner assigns the property', { rowClaims: false }, false],
  ['hides a layer an assignment hides without a claim', { rowAssigns: false }, false],
  [
    'takes a nested record assignment over the same record claim',
    { nestedAssigns: true, nestedClaims: false },
    true
  ],
  [
    'takes an outer claim over the nested record assignment',
    { nestedAssigns: true, rowClaims: false },
    false
  ],
  [
    'takes an outer assignment over the nested record claim',
    { rowAssigns: true, nestedClaims: false },
    true
  ]
] satisfies [string, Contributions, boolean][])('%s', (_, contributions, visible) => {
  expect(markVisibility(contributions)).toBe(visible)
})
