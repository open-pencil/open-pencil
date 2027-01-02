import { beforeAll, describe, expect, test } from 'bun:test'

import { figArchiveOf } from '#fig-tests/helpers/fig-fixtures'
import { neededByUnloadedPages } from '#fig/document/component/needs'
import { createArchiveDocumentReader } from '#fig/document/read'

import type { NodeChange, Paint } from '@open-pencil/kiwi/fig/codec'
import { guid } from '@open-pencil/test-support/fig/guid'
import { childOf } from '@open-pencil/test-support/fig/page'

const DOCUMENT = 0
const PARTS = 1
const INTERNAL = 3
const BUTTON = 10
const ICON = 11
const SET = 12
const SMALL = 13
const LARGE = 14
const UNUSED = 15
const OUTER = 16
const INNER = 17
const PREFERRING = 18
const UNNAMED = 24
const LIBRARY_SET = 21
const LIBRARY_SMALL = 22
const LIBRARY_LARGE = 23
const NESTED_ICON = 30
const STYLE = 40
const PLAIN_STYLE = 41
const DEFAULT = 60
const PREFERRED = 61
const FIRST_PAGE = 100
const FIRST_LAYER = 1000

const under = (parent: number) => childOf(parent, '!')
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
const swapValue = { varValue: { value: { symbolIdValue: { guid: guid(BUTTON) } } } }
const slotValue = { varValue: { value: { slotContentIdValue: { guid: guid(BUTTON) } } } }
const instanceOf = (component: number) => ({
  type: 'INSTANCE',
  symbolData: { symbolID: guid(component) }
})

/** A layer alone on its page, by how it names the Button, and the other components it brings. */
const REFERENCES: Array<[string, object, number[]?]> = [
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
  ],
  ['a pattern of a style named by its key', { styleIdForFill: { assetRef: { key: 'tiles' } } }],
  [
    'a pattern of a style in a vector region',
    { vectorData: { styleOverrideTable: [{ styleIdForFill: patternStyle }] } }
  ],
  ['an instance whose swap default is its parent component’s', instanceOf(INNER), [INNER]],
  [
    'an instance whose preferred value is its parent component’s parent’s',
    instanceOf(PREFERRING),
    [PREFERRING]
  ],
  [
    'an instance whose swap default is its parent component’s, copied without an ID',
    instanceOf(UNNAMED),
    [UNNAMED]
  ]
]

const pageOf = (reference: number): number => FIRST_PAGE + reference

/**
 * Parts holds the components, a Button with an Icon inside among them, and the internal page a
 * style painting with the Button and a set copied from a library. A page follows for each layer.
 */
const documentWith = (layers: readonly object[]) =>
  [
    { guid: guid(DOCUMENT), type: 'DOCUMENT' },
    { guid: guid(PARTS), type: 'CANVAS', ...childOf(DOCUMENT, '!') },
    { guid: guid(INTERNAL), type: 'CANVAS', internalOnly: true, ...childOf(DOCUMENT, '"') },
    {
      guid: guid(STYLE),
      type: 'FRAME',
      styleType: 'FILL',
      key: 'tiles',
      fillPaints: pattern,
      ...under(INTERNAL)
    },
    { guid: guid(PLAIN_STYLE), type: 'FRAME', styleType: 'FILL', ...under(INTERNAL) },
    { guid: guid(BUTTON), type: 'SYMBOL', key: 'button', ...under(PARTS) },
    { guid: guid(NESTED_ICON), ...instanceOf(ICON), ...under(BUTTON) },
    { guid: guid(ICON), type: 'SYMBOL', ...under(PARTS) },
    { guid: guid(SET), type: 'FRAME', componentPropDefs: [{ type: 'VARIANT' }], ...under(PARTS) },
    { guid: guid(SMALL), type: 'SYMBOL', ...under(SET) },
    { guid: guid(LARGE), type: 'SYMBOL', ...under(SET) },
    { guid: guid(UNUSED), type: 'SYMBOL', ...under(PARTS) },
    {
      guid: guid(OUTER),
      type: 'SYMBOL',
      componentPropDefs: [
        {
          id: guid(DEFAULT),
          type: 'INSTANCE_SWAP',
          varValue: { value: { symbolIdValue: { guid: guid(BUTTON) } } }
        },
        {
          id: guid(PREFERRED),
          type: 'INSTANCE_SWAP',
          preferredValues: { instanceSwapValues: [{ key: 'button' }] }
        }
      ],
      ...under(PARTS)
    },
    {
      guid: guid(INNER),
      type: 'SYMBOL',
      componentPropDefs: [{ id: guid(62), parentPropDefId: guid(DEFAULT) }],
      ...childOf(OUTER, '!')
    },
    {
      guid: guid(UNNAMED),
      type: 'SYMBOL',
      componentPropDefs: [{ parentPropDefId: guid(DEFAULT) }],
      ...childOf(OUTER, '#')
    },
    { guid: guid(19), type: 'FRAME', ...childOf(OUTER, '"') },
    {
      guid: guid(PREFERRING),
      type: 'SYMBOL',
      componentPropDefs: [{ id: guid(63), parentPropDefId: guid(PREFERRED) }],
      ...under(19)
    },
    {
      guid: guid(LIBRARY_SET),
      type: 'FRAME',
      componentPropDefs: [{ type: 'VARIANT' }],
      ...under(INTERNAL)
    },
    { guid: guid(LIBRARY_SMALL), type: 'SYMBOL', ...under(LIBRARY_SET) },
    { guid: guid(LIBRARY_LARGE), type: 'SYMBOL', ...under(LIBRARY_SET) },
    ...layers.flatMap((layer, index) => [
      { guid: guid(pageOf(index)), type: 'CANVAS', ...childOf(DOCUMENT, `#${index}`) },
      { guid: guid(FIRST_LAYER + index), type: 'FRAME', ...under(pageOf(index)), ...layer }
    ])
  ] as NodeChange[]

/** As saved after deleting the styles and components, which Figma keeps on its internal page. */
const withDeletedDefinitions = (records: NodeChange[]): NodeChange[] =>
  records.map((record) => {
    if (record.styleType) {
      return { ...record, isSoftDeleted: true }
    }
    const isOnParts = record.parentIndex?.guid.localID === PARTS
    return isOnParts ? { ...record, isSoftDeleted: true, ...under(INTERNAL) } : record
  })

/** What the page reader brings in with each page of a saved file, and what the note says. */
async function open(records: NodeChange[]) {
  const { reader, componentNeeds } = createArchiveDocumentReader(
    await figArchiveOf(records),
    new Set()
  )
  const pageIds = reader.pages.map((page) => page.id)
  const components = (ids: Iterable<string>): string[] =>
    [...ids].filter((id) => reader.recordHeader(id)?.type === 'SYMBOL').sort()
  const needed = (page: string) =>
    neededByUnloadedPages(componentNeeds, new Set(pageIds.filter((id) => id !== page)))
  const select = (page: string) => reader.selectPages(new Set([page]))
  return {
    pageIds,
    needed,
    neededComponents: (page: string) => components(needed(page)),
    content: (page: string) => select(page).dependencyClosure.contentIds,
    readComponents: (page: string): string[] => {
      const selected = select(page)
      const planned = selected.planComponents([selected.readPage(page)])
      return components(
        new Set([
          ...selected.dependencyClosure.contentIds,
          ...planned.map((component) => component.sourceId)
        ])
      )
    }
  }
}

const idsOf = (...ids: number[]): string[] => ids.map((id) => `1:${id}`).sort()

describe.each<[string, (records: NodeChange[]) => NodeChange[]]>([
  ['as made', (records) => records],
  ['saved after its styles and components were deleted', withDeletedDefinitions]
])('a file with every kind of reference, %s', (_, saved) => {
  let file: Awaited<ReturnType<typeof open>>
  beforeAll(async () => {
    file = await open(saved(documentWith(REFERENCES.map(([, layer]) => layer))))
  })

  test.each(
    REFERENCES.map(([name, , others = []], index) => ({ name, others, page: `1:${pageOf(index)}` }))
  )('$name needs the component and the ones inside it', ({ page, others }) => {
    const components = idsOf(BUTTON, ICON, ...others)
    expect(file.readComponents(page)).toEqual(components)
    expect(file.neededComponents(page)).toEqual(components)
  })

  test('the note names the components each page read brings in, and no others', () => {
    const byPage = (components: (page: string) => string[]) =>
      file.pageIds.map((page) => [page, components(page)])
    expect(byPage(file.neededComponents)).toEqual(byPage(file.readComponents))
  })
})

test.each<[string, object]>([
  ['a pattern', { fillPaints: [{ type: 'PATTERN', sourceNodeId: guid(NESTED_ICON) }] }],
  [
    'a slot’s content',
    {
      type: 'INSTANCE',
      componentPropAssignments: [
        { varValue: { value: { slotContentIdValue: { guid: guid(NESTED_ICON) } } } }
      ]
    }
  ]
])('%s naming a layer inside a component needs that layer', async (_, layer) => {
  const file = await open(documentWith([layer]))
  const page = `1:${pageOf(0)}`
  expect([...file.content(page)]).toContain(`1:${NESTED_ICON}`)
  expect([...file.needed(page)]).toContain(`1:${NESTED_ICON}`)
})

test.each<[string, number, number[]]>([
  ['a variant needs its whole set', SMALL, [SMALL, LARGE]],
  ['a variant of a library’s set needs itself alone', LIBRARY_SMALL, [LIBRARY_SMALL]]
])('%s', async (_, variant, components) => {
  const file = await open(documentWith([instanceOf(variant)]))
  const page = `1:${pageOf(0)}`
  expect(file.readComponents(page)).toEqual(idsOf(...components))
  expect(file.neededComponents(page)).toEqual(idsOf(...components))
})

test('the note keeps no style that leads to no component', async () => {
  const file = await open(documentWith([{ styleIdForFill: { guid: guid(PLAIN_STYLE) } }]))
  expect([...file.needed(`1:${pageOf(0)}`)]).toEqual([])
})

test('a style’s paints replace the layer’s own, whose pattern no read follows', async () => {
  const solid: Paint[] = [{ type: 'SOLID', color: { r: 1, g: 0, b: 0, a: 1 } }]
  const records = documentWith([
    { fillPaints: pattern, styleIdForFill: { guid: guid(PLAIN_STYLE) } }
  ]).map((record) =>
    record.guid?.localID === PLAIN_STYLE ? { ...record, fillPaints: solid } : record
  )
  const file = await open(records)
  const page = `1:${pageOf(0)}`
  expect(file.readComponents(page)).toEqual([])
  expect(file.neededComponents(page)).toEqual([])
})

test('a component copying a property its parents lack refuses only the pages reading it', async () => {
  const file = await open([
    ...documentWith([instanceOf(UNUSED), instanceOf(BUTTON)]).filter(
      (record) => record.guid?.localID !== UNUSED
    ),
    {
      guid: guid(UNUSED),
      type: 'SYMBOL',
      componentPropDefs: [{ id: guid(64), parentPropDefId: guid(99) }],
      ...under(PARTS)
    }
  ] as NodeChange[])
  expect(() => file.readComponents(`1:${pageOf(0)}`)).toThrow('Missing parent property 1:99')
  expect(file.neededComponents(`1:${pageOf(1)}`)).toEqual(idsOf(BUTTON, ICON))
})

test('a loaded page needs nothing', async () => {
  const { componentNeeds } = createArchiveDocumentReader(
    await figArchiveOf(documentWith([instanceOf(BUTTON)])),
    new Set()
  )
  expect([...neededByUnloadedPages(componentNeeds, new Set(componentNeeds.pageIds))]).toEqual([])
})
