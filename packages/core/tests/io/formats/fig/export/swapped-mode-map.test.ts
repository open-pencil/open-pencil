import { expect, test } from 'bun:test'

import { exportFigFile } from '@open-pencil/core/io/formats/fig'
import { materializeDocument, parseFigBuffer } from '@open-pencil/fig'
import { initCodec, type NodeChange } from '@open-pencil/kiwi/fig/codec'
import type { SceneGraph } from '@open-pencil/scene-graph'
import { expectDefined } from '@open-pencil/test-support/assert'

const id = (localID: number) => ({ sessionID: 1, localID })
const onPage = (position: string) => ({ parentIndex: { guid: id(2), position } })
const SIZES = 3
const [COMPACT, WIDE] = [10, 11]
const [COMPACT_LEAF, WIDE_LEAF, CARD, NESTED, OUTER] = [20, 21, 5, 6, 7]

function pinned(mode: number): Partial<NodeChange> {
  return {
    variableModeBySetMap: {
      entries: [{ variableSetID: { guid: id(SIZES) }, variableModeID: id(mode) }]
    }
  }
}

function swappedNestedRecords(): NodeChange[] {
  return [
    { guid: id(1), type: 'DOCUMENT' },
    { guid: id(2), type: 'CANVAS', name: 'Page', parentIndex: { guid: id(1), position: '!' } },
    {
      guid: id(SIZES),
      type: 'VARIABLE_SET',
      name: 'Sizes',
      variableSetModes: [
        { id: id(COMPACT), name: 'Compact', sortPosition: 'a' },
        { id: id(WIDE), name: 'Wide', sortPosition: 'b' }
      ]
    },
    {
      guid: id(COMPACT_LEAF),
      type: 'SYMBOL',
      name: 'Small',
      size: { x: 40, y: 10 },
      ...onPage('a'),
      ...pinned(COMPACT)
    },
    {
      guid: id(WIDE_LEAF),
      type: 'SYMBOL',
      name: 'Large',
      size: { x: 64, y: 10 },
      ...onPage('b'),
      ...pinned(WIDE)
    },
    { guid: id(CARD), type: 'SYMBOL', name: 'Card', size: { x: 100, y: 10 }, ...onPage('c') },
    {
      guid: id(NESTED),
      type: 'INSTANCE',
      name: 'Nested',
      size: { x: 40, y: 10 },
      parentIndex: { guid: id(CARD), position: 'a' },
      symbolData: { symbolID: id(COMPACT_LEAF) },
      ...pinned(COMPACT)
    },
    {
      guid: id(OUTER),
      type: 'INSTANCE',
      name: 'Outer',
      size: { x: 100, y: 10 },
      ...onPage('d'),
      symbolData: {
        symbolID: id(CARD),
        symbolOverrides: [{ guidPath: { guids: [id(NESTED)] }, overriddenSymbolID: id(WIDE_LEAF) }]
      } as NodeChange['symbolData']
    }
  ]
}

function swappedModeName(graph: SceneGraph): string | undefined {
  const outer = expectDefined(
    [...graph.getAllNodes()].find((node) => node.name === 'Outer'),
    'outer instance'
  )
  const swapped = expectDefined(graph.getChildren(outer.id)[0], 'swapped instance')
  const sizes = expectDefined(
    [...graph.variableCollections.values()].find((collection) => collection.name === 'Sizes'),
    'collection'
  )
  const modeId = graph.getNodeVariableModeId(swapped.id, sizes.id)
  return sizes.modes.find((mode) => mode.modeId === modeId)?.name
}

test('a swapped nested instance keeps its replacement mode through export and reopening', async () => {
  const { graph } = materializeDocument(swappedNestedRecords(), [], { derivedBounds: true })
  expect(swappedModeName(graph)).toBe('Wide')

  await initCodec()
  const parsed = parseFigBuffer((await exportFigFile(graph)).slice().buffer)
  const reopened = materializeDocument(parsed.nodeChanges, parsed.blobs, { derivedBounds: true })

  expect(swappedModeName(reopened.graph)).toBe('Wide')
})

test('a swapped nested instance keeps its replacement mode when its outer component syncs', () => {
  const { graph } = materializeDocument(swappedNestedRecords(), [], { derivedBounds: true })
  const card = expectDefined(
    [...graph.getAllNodes()].find((node) => node.name === 'Card'),
    'card component'
  )

  graph.syncInstances(card.id)

  expect(swappedModeName(graph)).toBe('Wide')
})
