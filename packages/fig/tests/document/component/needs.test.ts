import { expect, test } from 'bun:test'

import { createComponentNeeds, neededByUnloadedPages } from '#fig/document/component/needs'
import { collectSceneDependencies, createSceneDocument } from '#fig/document/dependency-closure'
import { createResourceResolver } from '#fig/document/resource-reference'
import { createSourceIndex } from '#fig/instance-overrides/source-index'

import type { NodeChange, Paint } from '@open-pencil/kiwi/fig/codec'
import { guid } from '@open-pencil/test-support/fig/guid'

const PARTS = 1
const USES = 2
const INTERNAL = 3
const BUTTON = 10
const ICON = 11
const SET = 12
const SMALL = 13
const LARGE = 14
const UNUSED = 15
const LAYER = 20
const STYLE = 40

const under = (parent: number) => ({ parentIndex: { guid: guid(parent), position: '!' } })
const pattern: Paint[] = [{ type: 'PATTERN', sourceNodeId: guid(BUTTON) }]
const patternStyle = { guid: guid(STYLE) }
const changesToButton = [
  {
    id: guid(50),
    event: { interactionType: 'ON_HOVER' },
    actions: [
      {
        connectionType: 'INTERNAL_NODE',
        navigationType: 'SWAP_STATE',
        transitionNodeID: guid(BUTTON)
      }
    ]
  }
]

/**
 * Parts holds the components, a Button with an Icon inside among them, and the internal page a
 * style painting with the Button; Uses holds `layer`.
 */
const document = (layer: Partial<NodeChange>) =>
  [
    { guid: guid(PARTS), type: 'CANVAS' },
    { guid: guid(USES), type: 'CANVAS' },
    { guid: guid(INTERNAL), type: 'CANVAS', internalOnly: true },
    {
      guid: guid(STYLE),
      type: 'FRAME',
      styleType: 'FILL',
      fillPaints: pattern,
      ...under(INTERNAL)
    },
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

const componentsIn = (records: readonly NodeChange[], ids: Iterable<string>): string[] => {
  const { sources } = createSourceIndex(records)
  return [...ids].filter((id) => sources.get(id)?.type === 'SYMBOL').sort()
}

/** The components the page reader brings along with the page holding the layer. */
function read(records: readonly NodeChange[]): string[] {
  const scene = createSceneDocument(records, createSourceIndex(records))
  const { contentIds } = collectSceneDependencies(scene, new Set([`1:${USES}`]))
  return componentsIn(records, contentIds)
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
  ['a pattern on an underline', { textDecorationFillPaints: pattern }],
  ['a pattern of its fill style', { styleIdForFill: patternStyle }],
  ['a pattern of its stroke style', { styleIdForStrokeFill: patternStyle }],
  [
    'a pattern of a style on some words',
    { textData: { styleOverrideTable: [{ styleIdForFill: patternStyle }] } }
  ],
  [
    'a pattern of a style inside an instance',
    { type: 'INSTANCE', symbolData: { symbolOverrides: [{ styleIdForFill: patternStyle }] } }
  ],
  ['an interaction changing to it', { prototypeInteractions: changesToButton }],
  [
    'an interaction inside an instance changing to it',
    {
      type: 'INSTANCE',
      symbolData: { symbolOverrides: [{ prototypeInteractions: changesToButton }] }
    }
  ]
])('%s on an unloaded page needs its component and the ones inside it', (_, layer) => {
  const records = document(layer)
  expect(read(records)).toEqual(['1:10', '1:11'])
  expect(componentsIn(records, needed(records, [PARTS, INTERNAL]))).toEqual(['1:10', '1:11'])
})

test.each<[string, object]>([
  ['a pattern', { fillPaints: [{ type: 'PATTERN', sourceNodeId: guid(30) }] }],
  [
    'a slot’s content',
    {
      type: 'INSTANCE',
      componentPropAssignments: [
        { varValue: { value: { slotContentIdValue: { guid: guid(30) } } } }
      ]
    }
  ]
])('%s naming a layer inside a component needs that layer', (_, layer) => {
  expect(needed(document(layer), [PARTS, INTERNAL])).toContain('1:30')
})

test('a variant on an unloaded page needs its whole set', () => {
  const uses = document({ type: 'INSTANCE', symbolData: { symbolID: guid(SMALL) } })
  expect(needed(uses, [PARTS, INTERNAL])).toEqual(['1:12', '1:13', '1:14'])
})

test('the note keeps no style that leads to no component', () => {
  const records = document({ styleIdForFill: { guid: guid(41) } })
  records.push({ guid: guid(41), type: 'FRAME', styleType: 'FILL', ...under(INTERNAL) })
  expect(needed(records, [PARTS, INTERNAL])).toEqual([])
})

test('a loaded page needs nothing', () => {
  const uses = document({ type: 'INSTANCE', symbolData: { symbolID: guid(BUTTON) } })
  expect(needed(uses, [PARTS, USES, INTERNAL])).toEqual([])
})
