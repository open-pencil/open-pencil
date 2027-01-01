import { expect, test } from 'bun:test'

import { createComponentNeeds, neededByUnloadedPages } from '#fig/document/component/needs'
import { createResourceResolver } from '#fig/document/resource-reference'
import { createSourceIndex } from '#fig/instance-overrides/source-index'

import type { NodeChange, Paint } from '@open-pencil/kiwi/fig/codec'
import { guid } from '@open-pencil/test-support/fig/guid'

const PARTS = 1
const USES = 2
const BUTTON = 10
const ICON = 11
const SET = 12
const SMALL = 13
const LARGE = 14
const UNUSED = 15
const LAYER = 20

const under = (parent: number) => ({ parentIndex: { guid: guid(parent), position: '!' } })
const pattern: Paint[] = [{ type: 'PATTERN', sourceNodeId: guid(BUTTON) }]

/** Parts holds the components, a Button with an Icon inside among them; Uses holds `layer`. */
const document = (layer: Partial<NodeChange>) =>
  [
    { guid: guid(PARTS), type: 'CANVAS' },
    { guid: guid(USES), type: 'CANVAS' },
    { guid: guid(BUTTON), type: 'SYMBOL', key: 'button', ...under(PARTS) },
    { guid: guid(30), type: 'INSTANCE', symbolData: { symbolID: guid(ICON) }, ...under(BUTTON) },
    { guid: guid(ICON), type: 'SYMBOL', ...under(PARTS) },
    { guid: guid(SET), type: 'FRAME', componentPropDefs: [{ type: 'VARIANT' }], ...under(PARTS) },
    { guid: guid(SMALL), type: 'SYMBOL', ...under(SET) },
    { guid: guid(LARGE), type: 'SYMBOL', ...under(SET) },
    { guid: guid(UNUSED), type: 'SYMBOL', ...under(PARTS) },
    { guid: guid(LAYER), type: 'FRAME', ...under(USES), ...layer }
  ] as NodeChange[]

function needed(records: readonly NodeChange[], loadedPages: readonly number[]): string[] {
  const needs = createComponentNeeds(
    createSourceIndex(records).sources,
    createResourceResolver(records)
  )
  for (const record of records) {
    needs.add(record)
  }
  const loaded = new Set(loadedPages.map((page) => `1:${page}`))
  return [...neededByUnloadedPages(needs.needs(), loaded)].sort()
}

const swapValue = { varValue: { value: { symbolIdValue: { guid: guid(BUTTON) } } } }
const slotValue = { varValue: { value: { slotContentIdValue: { guid: guid(BUTTON) } } } }

test.each<[string, object]>([
  ['an instance', { type: 'INSTANCE', symbolData: { symbolID: guid(BUTTON) } }],
  [
    'an instance swapped inside another',
    { type: 'INSTANCE', symbolData: { symbolOverrides: [{ overriddenSymbolID: guid(BUTTON) }] } }
  ],
  ['a swap property’s value', { type: 'INSTANCE', componentPropAssignments: [swapValue] }],
  ['a slot’s content', { type: 'INSTANCE', componentPropAssignments: [slotValue] }],
  [
    'a swap property’s default',
    { componentPropDefs: [{ type: 'INSTANCE_SWAP', initialValue: { guidValue: guid(BUTTON) } }] }
  ],
  [
    'a swap property’s preferred value',
    {
      componentPropDefs: [
        {
          type: 'INSTANCE_SWAP',
          preferredValues: { instanceSwapValues: [{ key: 'button' }, { key: 'of a library' }] }
        }
      ]
    }
  ],
  ['a pattern fill', { fillPaints: pattern }],
  ['a pattern stroke', { strokePaints: pattern }],
  [
    'a pattern in a vector region',
    { vectorData: { styleOverrideTable: [{ fillPaints: pattern }] } }
  ],
  ['a pattern on some words', { textData: { styleOverrideTable: [{ fillPaints: pattern }] } }],
  ['a pattern on an underline', { textDecorationFillPaints: pattern }]
])('%s on an unloaded page needs its component and the ones inside it', (_, layer) => {
  expect(needed(document(layer), [PARTS])).toEqual(['1:10', '1:11'])
})

test('a variant on an unloaded page needs its whole set', () => {
  const uses = document({ type: 'INSTANCE', symbolData: { symbolID: guid(SMALL) } })
  expect(needed(uses, [PARTS])).toEqual(['1:12', '1:13', '1:14'])
})

test('a loaded page needs nothing', () => {
  const uses = document({ type: 'INSTANCE', symbolData: { symbolID: guid(BUTTON) } })
  expect(needed(uses, [PARTS, USES])).toEqual([])
})
