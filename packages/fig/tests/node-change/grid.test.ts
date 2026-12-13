import { expect, test } from 'bun:test'

import { figArchiveOf } from '#fig-tests/helpers/fig-fixtures'
import { materializeFigArchive } from '#fig/index'
import { FigBlobTable } from '#fig/node-change/blobs'
import { nodeChangeToProps } from '#fig/node-change/convert'
import { sceneNodeToKiwi } from '#fig/node-change/serialize'

import type { NodeChange } from '@open-pencil/kiwi/fig/codec'
import { guidToString } from '@open-pencil/kiwi/fig/guid'
import { expectDefined } from '@open-pencil/test-support/assert'
import { guid } from '@open-pencil/test-support/fig/guid'

const gridId = guid(8, 41)
const col1 = guid(9, 20)
const col2 = guid(8, 90)
const row = guid(9, 13)

const sizing = (type: 'FLEX' | 'HUG', value: number) => ({
  minSizing: { type, value },
  maxSizing: { type, value }
})

const positionMap = {
  entries: [
    { id: col2, position: 'a' },
    { id: col1, position: '!' }
  ]
}
const sizingMap = {
  entries: [
    { id: col1, trackSize: sizing('FLEX', 2) },
    { id: col2, trackSize: sizing('FLEX', 3) }
  ]
}
const frame: NodeChange = {
  guid: gridId,
  type: 'FRAME',
  gridColumns: positionMap,
  gridColumnsSizing: sizingMap,
  gridRows: { entries: [{ id: row, position: '!' }] },
  gridRowsSizing: { entries: [{ id: row, trackSize: sizing('HUG', 1) }] },
  gridColumnGap: 3
}
Object.assign(frame, { stackMode: 'GRID' })
const child: NodeChange = { type: 'RECTANGLE', gridColumnAnchor: col2, gridRowAnchor: row }

test('joins sizing by GUID and resolves a cell by position order, not wire-array order or GUID', () => {
  const props = nodeChangeToProps(frame, [])
  expect(props.layoutMode).toBe('GRID')
  expect(props.gridTemplateColumns).toEqual([
    { sizing: 'FR', value: 2 },
    { sizing: 'FR', value: 3 }
  ])
  expect(props.gridTemplateRows).toEqual([{ sizing: 'AUTO', value: 0 }])
  expect(props.gridRowGap).toBe(0)
  expect(nodeChangeToProps(child, [], 'source', frame).gridPosition).toEqual({
    column: 2,
    row: 1,
    columnSpan: 1,
    rowSpan: 1
  })
})

test('distinguishes an automatic axis from an invalid anchor or absolute positioning', () => {
  const autoRow = { ...child, gridRowAnchor: undefined }
  expect(nodeChangeToProps(autoRow, [], 'source', frame).gridPosition).toEqual({
    column: 2,
    row: 0,
    columnSpan: 1,
    rowSpan: 1
  })
  for (const invalid of [
    { ...child, gridColumnAnchor: guid(9, 21) },
    { ...autoRow, gridColumnAnchor: undefined },
    { ...autoRow, gridRowSpan: 0 },
    { ...child, stackPositioning: 'ABSOLUTE' }
  ]) {
    expect(nodeChangeToProps(invalid, [], 'source', frame).gridPosition).toBeNull()
  }
})

test('does not partially convert a grid with duplicate order keys, duplicate IDs, or missing sizing', () => {
  for (const gridColumns of [
    {
      entries: [
        { id: col1, position: '!' },
        { id: col1, position: 'a' }
      ]
    },
    {
      entries: [
        { id: col1, position: '!' },
        { id: col2, position: '!' }
      ]
    },
    {
      entries: [
        { id: col1, position: '!' },
        { id: guid(9, 999), position: 'a' }
      ]
    }
  ]) {
    const invalid = { ...frame, gridColumns }
    const props = nodeChangeToProps(invalid, [])
    expect(props.layoutMode).toBe('NONE')
    expect(props.gridTemplateRows).toBeUndefined()
    expect(nodeChangeToProps(child, [], 'source', invalid).gridPosition).toBeNull()
  }
})

test('a mixed min/max axis stays entirely raw on import and full re-export', async () => {
  const document = guid(0, 0)
  const page = guid(1, 0)
  const mixed = {
    entries: [
      { id: col1, trackSize: sizing('FLEX', 2) },
      {
        id: col2,
        trackSize: { minSizing: { type: 'HUG', value: 1 }, maxSizing: { type: 'FLEX', value: 3 } }
      }
    ]
  }
  const records = [
    { guid: document, type: 'DOCUMENT' },
    { guid: page, type: 'CANVAS', parentIndex: { guid: document, position: '!' } },
    { ...frame, parentIndex: { guid: page, position: '!' }, gridColumnsSizing: mixed },
    { ...child, guid: guid(8, 42), parentIndex: { guid: gridId, position: '!' }, gridRowSpan: 2 }
  ]
  const { graph } = materializeFigArchive(await figArchiveOf(records))
  const node = expectDefined(graph.getNode(guidToString(gridId)))
  expect(node.layoutMode).toBe('NONE')
  expect(node.gridTemplateColumns).toEqual([])
  expect(node.gridTemplateRows).toEqual([])
  expect(graph.getChildren(node.id)[0].gridPosition).toBeNull()
  graph.updateNode(node.id, { name: 'Renamed' })

  const [savedFrame, savedChild] = sceneNodeToKiwi(
    node,
    page,
    0,
    { value: 100 },
    graph,
    new FigBlobTable()
  )
  expect(savedFrame).toMatchObject({
    stackMode: 'GRID',
    gridColumns: positionMap,
    gridColumnsSizing: mixed,
    gridRows: frame.gridRows,
    gridRowsSizing: frame.gridRowsSizing,
    gridColumnGap: 3
  })
  expect(savedChild).toMatchObject({ gridRowAnchor: row, gridColumnAnchor: col2, gridRowSpan: 2 })
})
