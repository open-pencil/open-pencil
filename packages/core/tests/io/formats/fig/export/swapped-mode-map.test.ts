import { expect, test } from 'bun:test'

import { exportFigFile } from '@open-pencil/core/io/formats/fig'
import { materializeDocument, parseFigBuffer } from '@open-pencil/fig'
import { initCodec, type NodeChange } from '@open-pencil/kiwi/fig/codec'
import type { SceneGraph } from '@open-pencil/scene-graph'
import { expectDefined } from '@open-pencil/test-support/assert'
import { guid } from '@open-pencil/test-support/fig/guid'
import { pageRecords } from '@open-pencil/test-support/fig/page'

const onPage = (position: string) => ({ parentIndex: { guid: guid(2), position } })
const SIZES = 3
const [COMPACT, WIDE] = [10, 11]
const [COMPACT_LEAF, WIDE_LEAF, CARD, NESTED, OUTER] = [20, 21, 5, 6, 7]

function pinned(mode: number): Partial<NodeChange> {
  return {
    variableModeBySetMap: {
      entries: [{ variableSetID: { guid: guid(SIZES) }, variableModeID: guid(mode) }]
    }
  }
}

function swappedNestedRecords(): NodeChange[] {
  return [
    ...pageRecords({ document: 1, page: 2, name: 'Page' }),
    {
      guid: guid(SIZES),
      type: 'VARIABLE_SET',
      name: 'Sizes',
      variableSetModes: [
        { id: guid(COMPACT), name: 'Compact', sortPosition: 'a' },
        { id: guid(WIDE), name: 'Wide', sortPosition: 'b' }
      ]
    },
    {
      guid: guid(COMPACT_LEAF),
      type: 'SYMBOL',
      name: 'Small',
      size: { x: 40, y: 10 },
      ...onPage('a'),
      ...pinned(COMPACT)
    },
    {
      guid: guid(WIDE_LEAF),
      type: 'SYMBOL',
      name: 'Large',
      size: { x: 64, y: 10 },
      ...onPage('b'),
      ...pinned(WIDE)
    },
    { guid: guid(CARD), type: 'SYMBOL', name: 'Card', size: { x: 100, y: 10 }, ...onPage('c') },
    {
      guid: guid(NESTED),
      type: 'INSTANCE',
      name: 'Nested',
      size: { x: 40, y: 10 },
      parentIndex: { guid: guid(CARD), position: 'a' },
      symbolData: { symbolID: guid(COMPACT_LEAF) },
      ...pinned(COMPACT)
    },
    {
      guid: guid(OUTER),
      type: 'INSTANCE',
      name: 'Outer',
      size: { x: 100, y: 10 },
      ...onPage('d'),
      symbolData: {
        symbolID: guid(CARD),
        symbolOverrides: [
          { guidPath: { guids: [guid(NESTED)] }, overriddenSymbolID: guid(WIDE_LEAF) }
        ]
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
