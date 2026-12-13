import { expect, test } from 'bun:test'

import { encodeArchive } from '#core-tests/helpers/fig/archive'

import { exportFigFile, parseFigFile, populateFigPage } from '@open-pencil/core/io/formats/fig'
import { computeAllLayouts } from '@open-pencil/core/layout'
import { parseFigBuffer } from '@open-pencil/fig'
import type { NodeChange } from '@open-pencil/kiwi/fig/codec'
import { SceneGraph, type SceneNode } from '@open-pencil/scene-graph'
import { recordInstanceOverride } from '@open-pencil/scene-graph/instances'
import { expectDefined } from '@open-pencil/test-support/assert'

import { releaseFigArchive } from '#core/kiwi/fig/session/archive/access'

function record(bytes: Uint8Array, name: string): NodeChange {
  return expectDefined(
    parseFigBuffer(bytes.slice().buffer).nodeChanges.find((n) => n.name === name)
  )
}

function layer(graph: SceneGraph, name: string): SceneNode {
  return expectDefined([...graph.getAllNodes()].find((n) => n.name === name))
}

function box(node: SceneNode): number[] {
  return [node.x, node.y, node.width, node.height]
}

const columns = [
  { sizing: 'FIXED', value: 60 },
  { sizing: 'FR', value: 1 }
] as const
const rows = [
  { sizing: 'FIXED', value: 25 },
  { sizing: 'AUTO', value: 0 }
] as const
const secondCell = { column: 2, row: 2, columnSpan: 1, rowSpan: 1 }
const spanningCell = { column: 1, row: 1, columnSpan: 2, rowSpan: 2 }

function makeGrid(): SceneGraph {
  const graph = new SceneGraph()
  const frame = graph.createNode('FRAME', graph.getPages()[0].id, {
    name: 'Grid',
    width: 200,
    height: 80,
    layoutMode: 'GRID',
    gridTemplateColumns: [...columns],
    gridTemplateRows: [...rows],
    gridColumnGap: 10,
    gridRowGap: 7
  })
  graph.createNode('RECTANGLE', frame.id, {
    name: 'Second cell',
    width: 40,
    height: 30,
    layoutGrow: 1,
    gridPosition: secondCell
  })
  graph.createNode('RECTANGLE', frame.id, {
    name: 'Spanning cell',
    width: 15,
    height: 10,
    gridPosition: spanningCell
  })
  computeAllLayouts(graph)
  return graph
}

test('serializes grid mode, track sizing and matched anchors, spans, gaps and geometry', async () => {
  const bytes = await exportFigFile(makeGrid())
  const frame = record(bytes, 'Grid')
  const second = record(bytes, 'Second cell')
  const spanning = record(bytes, 'Spanning cell')

  expect(frame).toHaveProperty('stackMode', 'GRID')
  expect(frame.gridColumnGap).toBe(10)
  expect(frame.gridRowGap).toBe(7)
  const columnOrder = frame.gridColumns as {
    entries: { id: NodeChange['guid']; position: string }[]
  }
  const rowOrder = frame.gridRows as typeof columnOrder
  expect(columnOrder.entries.map((entry) => entry.position)).toEqual(['!', '"'])
  expect(rowOrder.entries.map((entry) => entry.position)).toEqual(['!', '"'])
  const [col1, col2] = columnOrder.entries.map((entry) => entry.id)
  const [row1, row2] = rowOrder.entries.map((entry) => entry.id)
  expect(new Set([col1, col2, row1, row2].map((id) => JSON.stringify(id))).size).toBe(4)
  const sizing = (type: string, value: number) => ({
    minSizing: { type, value },
    maxSizing: { type, value }
  })
  expect(frame.gridColumnsSizing).toEqual({
    entries: [
      { id: col1, trackSize: sizing('FIXED', 60) },
      { id: col2, trackSize: sizing('FLEX', 1) }
    ]
  })
  expect(frame.gridRowsSizing).toEqual({
    entries: [
      { id: row1, trackSize: sizing('FIXED', 25) },
      { id: row2, trackSize: sizing('HUG', 1) }
    ]
  })
  expect(second).toMatchObject({
    gridColumnAnchor: col2,
    gridRowAnchor: row2,
    transform: { m02: 70, m12: 32 },
    size: { x: 130, y: 30 }
  })
  expect(second).not.toHaveProperty('gridColumnSpan')
  expect(second).not.toHaveProperty('gridRowSpan')
  expect(spanning).toMatchObject({
    gridColumnAnchor: col1,
    gridRowAnchor: row1,
    gridColumnSpan: 2,
    gridRowSpan: 2
  })
})

test('reopens editable grid, reflows at new width and gaps, and saves the edits', async () => {
  const original = await exportFigFile(makeGrid())
  const copy = await parseFigFile(original.slice().buffer)
  const frame = layer(copy, 'Grid')
  const cell = layer(copy, 'Second cell')
  const spanning = layer(copy, 'Spanning cell')

  expect(await exportFigFile(copy)).toEqual(original)
  expect(frame.layoutMode).toBe('GRID')
  expect(frame).toMatchObject({
    gridTemplateColumns: columns,
    gridTemplateRows: rows,
    gridColumnGap: 10,
    gridRowGap: 7
  })
  expect(cell.gridPosition).toEqual(secondCell)
  expect(spanning.gridPosition).toEqual(spanningCell)
  expect(box(cell)).toEqual([70, 32, 130, 30])

  copy.updateNode(frame.id, { width: 300, gridColumnGap: 30, gridRowGap: 15 })
  copy.updateNode(spanning.id, { gridPosition: { ...secondCell, column: 1 } })
  computeAllLayouts(copy)
  expect(box(cell)).toEqual([90, 40, 210, 30])
  expect(box(spanning)).toEqual([0, 40, 15, 10])

  const edited = await exportFigFile(copy)
  const frameRecord = record(edited, 'Grid')
  expect(frameRecord).toMatchObject({ gridColumnGap: 30, gridRowGap: 15 })
  expect(frameRecord.gridColumns).toEqual(record(original, 'Grid').gridColumns)
  expect(frameRecord.gridRows).toEqual(record(original, 'Grid').gridRows)
  expect(record(edited, 'Spanning cell')).not.toHaveProperty('gridColumnSpan')
  expect(record(edited, 'Spanning cell')).not.toHaveProperty('gridRowSpan')

  const twice = await parseFigFile(edited.slice().buffer)
  expect(box(layer(twice, 'Second cell'))).toEqual([90, 40, 210, 30])
  expect(layer(twice, 'Spanning cell').gridPosition).toEqual({ ...secondCell, column: 1 })
  twice.updateNode(layer(twice, 'Grid').id, { width: 260, gridColumnGap: 20 })
  computeAllLayouts(twice)
  expect(box(layer(twice, 'Second cell'))).toEqual([80, 40, 180, 30])
})

test('edits a reopened track and writes a new child that names the saved tracks', async () => {
  const original = await exportFigFile(makeGrid())
  const previous = record(original, 'Grid')
  const copy = await parseFigFile(original.slice().buffer)
  const frame = layer(copy, 'Grid')
  copy.updateNode(frame.id, { gridTemplateColumns: [{ sizing: 'FIXED', value: 80 }, columns[1]] })
  copy.createNode('RECTANGLE', frame.id, {
    name: 'New cell',
    width: 10,
    height: 12,
    gridPosition: secondCell
  })
  computeAllLayouts(copy)

  const bytes = await exportFigFile(copy)
  const after = record(bytes, 'Grid')
  expect(after.gridColumns).toEqual(previous.gridColumns)
  expect(after.gridColumnsSizing).not.toEqual(previous.gridColumnsSizing)
  const existing = record(bytes, 'Second cell')
  expect(record(bytes, 'New cell')).toMatchObject({
    gridColumnAnchor: existing.gridColumnAnchor,
    gridRowAnchor: existing.gridRowAnchor
  })
  const twice = await parseFigFile(bytes.slice().buffer)
  expect(layer(twice, 'Grid').gridTemplateColumns).toEqual([
    { sizing: 'FIXED', value: 80 },
    columns[1]
  ])
  const newCell = layer(twice, 'New cell')
  expect(newCell.gridPosition).toEqual(secondCell)
  expect(box(newCell)).toEqual([90, 32, 10, 12])
})

function gridWithInstance(): SceneGraph {
  const graph = makeGrid()
  const component = graph.createNode('COMPONENT', graph.getPages()[0].id, {
    name: 'Grid definition',
    width: 120,
    height: 40,
    layoutMode: 'GRID',
    gridTemplateColumns: [...columns],
    gridTemplateRows: [...rows]
  })
  graph.createNode('RECTANGLE', component.id, {
    name: 'Definition cell',
    width: 10,
    height: 12,
    gridPosition: secondCell
  })
  graph.createInstance(component.id, layer(graph, 'Grid').id, {
    name: 'Grid copy',
    gridPosition: spanningCell
  })
  computeAllLayouts(graph)
  return graph
}

test('an instance in a grid and a cell inside the instance use their effective parents', async () => {
  const bytes = await exportFigFile(gridWithInstance())
  const copy = await parseFigFile(bytes.slice().buffer)
  const instance = layer(copy, 'Grid copy')
  expect(instance.gridPosition).toEqual(spanningCell)
  expect(instance.layoutMode).toBe('GRID')
  const [copiedCell] = copy.getChildren(instance.id)
  expect(copiedCell.gridPosition).toEqual(secondCell)
  copy.updateNode(instance.id, { gridColumnGap: 5 })
  computeAllLayouts(copy)
  expect(box(copiedCell).slice(0, 2)).toEqual([65, 25])

  copy.updateNode(copiedCell.id, { gridPosition: spanningCell })
  recordInstanceOverride(copy, copiedCell.id, ['gridPosition'])
  const again = await parseFigFile((await exportFigFile(copy)).slice().buffer)
  const placed = layer(again, 'Grid copy')
  const [moved] = again.getChildren(placed.id)
  expect(moved.gridPosition).toEqual(spanningCell)
  again.syncInstances(layer(again, 'Grid definition').id)
  expect(moved.gridPosition).toEqual(spanningCell)
  expect(again.getChildren(layer(again, 'Grid definition').id)[0].gridPosition).toEqual(secondCell)
  const definition = layer(again, 'Grid definition')
  again.updateNode(again.getChildren(definition.id)[0].id, { gridPosition: spanningCell })
  const single = { ...spanningCell, rowSpan: 1, columnSpan: 1 }
  again.updateNode(moved.id, { gridPosition: single })
  recordInstanceOverride(again, moved.id, ['gridPosition'])
  const resetSpan = await parseFigFile((await exportFigFile(again)).slice().buffer)
  expect(resetSpan.getChildren(placed.id)[0].gridPosition).toEqual(single)
})

test('sync does not reflow an instance whose own cell alignment is unsupported', async () => {
  const archive = parseFigBuffer((await exportFigFile(gridWithInstance())).slice().buffer)
  const instance = expectDefined(archive.nodeChanges.find((n) => n.name === 'Grid copy'))
  const cell = expectDefined(archive.nodeChanges.find((n) => n.name === 'Definition cell'))
  Object.assign(expectDefined(instance.symbolData), {
    symbolOverrides: [{ guidPath: { guids: [cell.guid] }, gridChildHorizontalAlign: 'CENTER' }]
  })
  const graph = await parseFigFile(encodeArchive(archive).slice().buffer)
  const placed = layer(graph, 'Grid copy')
  const master = layer(graph, 'Grid definition')
  const sibling = expectDefined(graph.createInstance(master.id, graph.getPages()[0].id))
  expect(placed.layoutMode).toBe('NONE')
  graph.updateNode(master.id, { gridColumnGap: 12 })
  graph.syncInstances(master.id)
  expect(placed.layoutMode).toBe('NONE')
  expect(placed.gridTemplateColumns).toEqual([])
  expect(placed.gridTemplateRows).toEqual([])
  expect(sibling.layoutMode).toBe('GRID')
  expect(sibling.gridColumnGap).toBe(12)
  releaseFigArchive(graph)
  const saved = await exportFigFile(graph)
  expect(record(saved, 'Grid copy').symbolData).toMatchObject({
    symbolOverrides: expect.arrayContaining([
      expect.objectContaining({ gridChildHorizontalAlign: 'CENTER' })
    ])
  })
  const reopened = await parseFigFile(saved.slice().buffer)
  expect(layer(reopened, 'Grid copy').layoutMode).toBe('NONE')
})

test('a child aligned to the center keeps its unsupported grid raw', async () => {
  const archive = parseFigBuffer((await exportFigFile(makeGrid())).slice().buffer)
  const cell = expectDefined(archive.nodeChanges.find((n) => n.name === 'Second cell'))
  cell.gridChildHorizontalAlign = 'CENTER'
  const graph = await parseFigFile(encodeArchive(archive).slice().buffer)
  expect(layer(graph, 'Grid').layoutMode).toBe('NONE')
  expect(layer(graph, 'Second cell').gridPosition).toBeNull()
  releaseFigArchive(graph)
  const saved = await exportFigFile(graph)
  expect(record(saved, 'Grid')).toMatchObject({ stackMode: 'GRID' })
  expect(record(saved, 'Second cell')).toMatchObject({
    gridChildHorizontalAlign: 'CENTER',
    gridRowAnchor: cell.gridRowAnchor,
    gridColumnAnchor: cell.gridColumnAnchor
  })
})

test('an instance loaded after a component edit writes the current tracks', async () => {
  const graph = new SceneGraph()
  const master = graph.createNode('COMPONENT', graph.getPages()[0].id, {
    name: 'Grid definition',
    layoutMode: 'GRID',
    gridTemplateColumns: [...columns],
    gridTemplateRows: [...rows]
  })
  const page = graph.addPage('Placed')
  graph.createInstance(master.id, page.id, { name: 'Grid copy' })
  const saved = await exportFigFile(graph)
  const copy = await parseFigFile(saved.slice().buffer, { populate: 'first-page' })
  const updated = [...columns, columns[1]]
  copy.updateNode(master.id, { gridTemplateColumns: updated })
  populateFigPage(copy, page.id)
  expect(layer(copy, 'Grid copy').gridTemplateColumns).toEqual(updated)
  releaseFigArchive(copy)
  const next = await exportFigFile(copy)
  expect(record(next, 'Grid copy').gridColumns).toHaveProperty('entries.length', updated.length)
  const reopened = await parseFigFile(next.slice().buffer)
  expect(layer(reopened, 'Grid copy').gridTemplateColumns).toEqual(updated)
})

test('moving only a cell into an implicit track also patches the parent axis', async () => {
  const bytes = await exportFigFile(makeGrid())
  for (const full of [false, true]) {
    const graph = await parseFigFile(bytes.slice().buffer)
    if (full) releaseFigArchive(graph)
    const cell = { ...secondCell, row: 3 }
    graph.updateNode(layer(graph, 'Second cell').id, { gridPosition: cell })
    const saved = await exportFigFile(graph)
    const reopened = await parseFigFile(saved.slice().buffer)
    expect(layer(reopened, 'Second cell').gridPosition).toEqual(cell)
    expect(layer(reopened, 'Grid').gridTemplateRows).toEqual([
      ...rows,
      { sizing: 'AUTO', value: 0 }
    ])
    expect(layer(reopened, 'Spanning cell').gridPosition).toEqual(spanningCell)
  }
})

test('auto-flow on one axis keeps the explicit line and both spans on save', async () => {
  const graph = makeGrid()
  const rowOnly = { ...secondCell, column: 0, columnSpan: 2, row: 3 }
  const columnOnly = { ...secondCell, row: 0, rowSpan: 2 }
  graph.updateNode(layer(graph, 'Second cell').id, { gridPosition: rowOnly })
  graph.updateNode(layer(graph, 'Spanning cell').id, { gridPosition: columnOnly })
  const saved = await exportFigFile(graph)
  const opened = await parseFigFile(saved.slice().buffer)
  expect(layer(opened, 'Second cell').gridPosition).toEqual(rowOnly)
  expect(layer(opened, 'Spanning cell').gridPosition).toEqual(columnOnly)
  opened.updateNode(layer(opened, 'Second cell').id, { gridPosition: columnOnly })
  const again = await parseFigFile((await exportFigFile(opened)).slice().buffer)
  expect(layer(again, 'Second cell').gridPosition).toEqual(columnOnly)
})

test('an explicitly placed cell in an implicit row survives a save', async () => {
  const graph = makeGrid()
  graph.updateNode(layer(graph, 'Grid').id, { gridTemplateRows: [] })
  const next = await parseFigFile((await exportFigFile(graph)).slice().buffer)
  expect(layer(next, 'Second cell').gridPosition).toEqual(secondCell)
})

test('switching a reopened grid to linear layout clears obsolete frame fields', async () => {
  const original = await exportFigFile(makeGrid())
  const copy = await parseFigFile(original.slice().buffer)
  copy.updateNode(layer(copy, 'Grid').id, { layoutMode: 'VERTICAL', itemSpacing: 12 })
  computeAllLayouts(copy)

  const bytes = await exportFigFile(copy)
  const wireFrame = record(bytes, 'Grid')
  expect(wireFrame).toMatchObject({ stackMode: 'VERTICAL', stackSpacing: 12 })
  expect(Object.keys(wireFrame).filter((key) => key.startsWith('grid'))).toEqual([])
  const reopened = await parseFigFile(bytes.slice().buffer)
  expect(layer(reopened, 'Second cell').gridPosition).toBeNull()
})

test('linear layouts write no grid tracks or anchors and keep their own spacing', async () => {
  const graph = makeGrid()
  const frame = layer(graph, 'Grid')
  graph.updateNode(frame.id, { layoutMode: 'HORIZONTAL', itemSpacing: 12 })
  graph.updateNode(layer(graph, 'Second cell').id, { width: 40, layoutGrow: 0 })
  computeAllLayouts(graph)
  const bytes = await exportFigFile(graph)
  const wireFrame = record(bytes, 'Grid')
  const wireSpanning = record(bytes, 'Spanning cell')
  expect(wireFrame).toMatchObject({ stackMode: 'HORIZONTAL', stackSpacing: 12 })
  expect(Object.keys(wireFrame).filter((key) => key.startsWith('grid'))).toEqual([])
  expect(Object.keys(wireSpanning).filter((key) => key.startsWith('grid'))).toEqual([])

  const copy = await parseFigFile(bytes.slice().buffer)
  expect(layer(copy, 'Grid').layoutMode).toBe('HORIZONTAL')
  expect(layer(copy, 'Spanning cell').x).toBe(52)
  copy.updateNode(layer(copy, 'Grid').id, { itemSpacing: 23 })
  computeAllLayouts(copy)
  expect(layer(copy, 'Spanning cell').x).toBe(63)
})
