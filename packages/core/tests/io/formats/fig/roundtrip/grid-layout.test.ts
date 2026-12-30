import { expect, test } from 'bun:test'

import { isEqual } from 'es-toolkit/predicate'

import { exportFigFile, parseFigFile, populateFigPage } from '@open-pencil/core/io/formats/fig'
import { computeAllLayouts } from '@open-pencil/core/layout'
import { parseFigBuffer } from '@open-pencil/fig'
import { symbolOverridesOf } from '@open-pencil/fig/instance-overrides'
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
  const sizing = (type: 'FIXED' | 'FLEX' | 'HUG', value: number) => ({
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
})

test('an instance saves the track sizes and gaps it changes on the tracks of its component', async () => {
  const graph = gridWithInstance()
  const instance = layer(graph, 'Grid copy')
  const wider = [{ sizing: 'FIXED', value: 80 }, columns[1]] as const
  graph.updateNode(instance.id, { gridTemplateColumns: [...wider], gridRowGap: 4 })
  recordInstanceOverride(graph, instance.id, ['gridTemplateColumns', 'gridRowGap'])
  const saved = await exportFigFile(graph)
  const [first, second] = trackIds(record(saved, 'Grid definition'), 'gridColumns')
  const claims = symbolOverridesOf(record(saved, 'Grid copy'))
  expect(Object.assign({}, ...claims)).toMatchObject({
    gridRowGap: 4,
    gridColumnsSizing: { entries: [{ id: first }, { id: second }] }
  })
  expect(trackIds(record(saved, 'Grid copy'), 'gridColumns')).toEqual([first, second])

  const copy = await parseFigFile(saved.slice().buffer)
  const definition = layer(copy, 'Grid definition')
  copy.updateNode(definition.id, { gridColumnGap: 6, gridTemplateColumns: [...columns] })
  copy.syncInstances(definition.id)
  expect(layer(copy, 'Grid copy')).toMatchObject({
    gridTemplateColumns: wider,
    gridTemplateRows: rows,
    gridColumnGap: 6,
    gridRowGap: 4
  })
})

test('a scaled instance scales its fixed tracks and gaps, and saves its own in component lengths', async () => {
  const graph = gridWithInstance()
  const page = graph.getPages()[0].id
  const definition = layer(graph, 'Grid definition')
  graph.updateNode(definition.id, { gridColumnGap: 5 })
  const instance = expectDefined(graph.createInstance(definition.id, page, { name: 'Scaled' }))
  graph.updateNode(instance.id, { componentScale: 2 })
  graph.syncInstance(instance.id)
  graph.updateNode(instance.id, { gridRowGap: 8 })
  recordInstanceOverride(graph, instance.id, ['gridRowGap'])
  const doubled = {
    gridTemplateColumns: [{ sizing: 'FIXED', value: 120 }, columns[1]],
    gridColumnGap: 10,
    gridRowGap: 8
  }
  expect(layer(graph, 'Scaled')).toMatchObject(doubled)
  const saved = await exportFigFile(graph)
  const claims = symbolOverridesOf(record(saved, 'Scaled'))
  expect(Object.assign({}, ...claims)).toHaveProperty('gridRowGap', 4)
  const reopened = await parseFigFile(saved.slice().buffer)
  expect(layer(reopened, 'Scaled')).toMatchObject(doubled)
  reopened.syncInstances(layer(reopened, 'Grid definition').id)
  expect(layer(reopened, 'Scaled')).toMatchObject(doubled)
})

test('keeps how layers sit in their cells', async () => {
  const graph = makeGrid()
  const align = { gridChildHorizontalAlign: 'CENTER', gridChildVerticalAlign: 'MAX' } as const
  graph.updateNode(layer(graph, 'Second cell').id, align)
  const saved = await exportFigFile(graph)
  expect(record(saved, 'Second cell')).toMatchObject(align)
  expect(record(saved, 'Spanning cell')).not.toHaveProperty('gridChildHorizontalAlign')
  const copy = await parseFigFile(saved.slice().buffer)
  expect(layer(copy, 'Grid').layoutMode).toBe('GRID')
  expect(layer(copy, 'Second cell')).toMatchObject(align)
  copy.updateNode(layer(copy, 'Second cell').id, { gridChildHorizontalAlign: 'AUTO' })
  const again = record(await exportFigFile(copy), 'Second cell')
  expect(again.gridChildHorizontalAlign ?? 'AUTO').toBe('AUTO')
  expect(again.gridChildVerticalAlign).toBe('MAX')
})

function flowingGrid(fields: Partial<SceneNode>, count: number): SceneGraph {
  const graph = new SceneGraph()
  const frame = graph.createNode('FRAME', graph.getPages()[0].id, {
    name: 'Grid',
    width: 200,
    height: 80,
    layoutMode: 'GRID',
    gridTemplateColumns: [columns[1], columns[1]],
    gridTemplateRows: [columns[1]],
    ...fields
  })
  for (let index = 0; index < count; index++)
    graph.createNode('RECTANGLE', frame.id, { name: `Item ${index}`, width: 10, height: 10 })
  computeAllLayouts(graph)
  return graph
}

/** The IDs a record saves its grid's tracks under, in order. */
function trackIds(saved: NodeChange, axis: 'gridColumns' | 'gridRows'): NodeChange['guid'][] {
  return saved[axis]?.entries?.map(({ id }) => id) ?? []
}

/** The row and column a record names in a grid's record, counted from 1. */
function savedCell(bytes: Uint8Array, name: string): [number, number] {
  const grid = record(bytes, 'Grid')
  const cell = record(bytes, name)
  const line = (axis: 'gridColumns' | 'gridRows', anchor: NodeChange['guid']) =>
    trackIds(grid, axis).findIndex((id) => isEqual(id, anchor)) + 1
  return [line('gridRows', cell.gridRowAnchor), line('gridColumns', cell.gridColumnAnchor)]
}

test('saves layers without a cell in the cells the grid shows them in', async () => {
  // Figma leaves a layer whose record names no cell where it was.
  const saved = await exportFigFile(flowingGrid({}, 3))
  expect(savedCell(saved, 'Item 0')).toEqual([1, 1])
  expect(savedCell(saved, 'Item 1')).toEqual([1, 2])
  expect(savedCell(saved, 'Item 2')).toEqual([2, 1])
})

test('an edit that moves layers without a cell saves the cells they move to', async () => {
  const graph = flowingGrid({}, 2)
  await exportFigFile(graph)
  const first = await parseFigFile((await exportFigFile(graph)).slice().buffer)
  for (const name of ['Item 0', 'Item 1'])
    first.updateNode(layer(first, name).id, { gridPosition: null })
  const frame = layer(first, 'Grid')
  const added = first.createNode('RECTANGLE', frame.id, { name: 'Added', width: 10, height: 10 })
  first.insertChildAt(added.id, frame.id, 0)
  const saved = await exportFigFile(first)
  expect(savedCell(saved, 'Added')).toEqual([1, 1])
  expect(savedCell(saved, 'Item 0')).toEqual([1, 2])
  expect(savedCell(saved, 'Item 1')).toEqual([2, 1])
})

test('keeps automatic rows and grids that flow their layers', async () => {
  const flow = { gridAutoTracks: 'ROWS', gridItemsPositioning: 'ROW_AUTO_FLOW' } as const
  const graph = flowingGrid(flow, 3)
  const wide = { row: 1, column: 1, rowSpan: 1, columnSpan: 2 }
  graph.updateNode(layer(graph, 'Item 0').id, { gridPosition: wide })
  const saved = await exportFigFile(graph)
  const frame = record(saved, 'Grid')
  expect(frame).toMatchObject({ gridAutoTracks: 'ROWS', gridReflowEnabled: true })
  expect(frame.gridRows?.entries).toHaveLength(2)
  expect(record(saved, 'Item 0')).toMatchObject({ gridColumnSpan: 2 })
  for (const name of ['Item 0', 'Item 1', 'Item 2'])
    expect(record(saved, name)).not.toHaveProperty('gridColumnAnchor')
  const copy = await parseFigFile(saved.slice().buffer)
  expect(layer(copy, 'Grid')).toMatchObject(flow)
  copy.updateNode(layer(copy, 'Item 0').id, { visible: false })
  computeAllLayouts(copy)
  expect(layer(copy, 'Item 1').x).toBe(0)
  expect(layer(copy, 'Item 2').x).toBe(100)
  copy.updateNode(layer(copy, 'Grid').id, {
    gridAutoTracks: 'NONE',
    gridItemsPositioning: 'MANUAL'
  })
  const plain = await parseFigFile((await exportFigFile(copy)).slice().buffer)
  expect(layer(plain, 'Grid')).toMatchObject({
    gridAutoTracks: 'NONE',
    gridItemsPositioning: 'MANUAL'
  })
})

test('a hidden layer keeps the cell it remembers, also one another layer took', async () => {
  const graph = makeGrid()
  graph.updateNode(layer(graph, 'Second cell').id, { visible: false })
  const frame = layer(graph, 'Grid')
  graph.createNode('RECTANGLE', frame.id, {
    name: 'Taker',
    width: 5,
    height: 5,
    gridPosition: secondCell
  })
  graph.createNode('RECTANGLE', frame.id, { name: 'Never placed', visible: false })
  const saved = await exportFigFile(graph)
  expect(record(saved, 'Never placed')).not.toHaveProperty('gridColumnAnchor')
  const copy = await parseFigFile(saved.slice().buffer)
  expect(layer(copy, 'Second cell').gridPosition).toEqual(secondCell)
  expect(layer(copy, 'Taker').gridPosition).toEqual(secondCell)
  expect(layer(copy, 'Never placed').gridPosition).toBeNull()
})

test('new tracks and layers never take the ID of a saved track', async () => {
  const copy = await parseFigFile((await exportFigFile(makeGrid())).slice().buffer)
  const frame = layer(copy, 'Grid')
  copy.updateNode(frame.id, { gridTemplateColumns: [...columns, columns[1]] })
  for (let index = 0; index < 8; index++)
    copy.createNode('RECTANGLE', frame.id, { name: `New ${index}`, width: 5, height: 5 })
  const saved = await exportFigFile(copy)
  const grid = record(saved, 'Grid')
  const layers = parseFigBuffer(saved.slice().buffer).nodeChanges.map(({ guid }) => guid)
  const ids = [...trackIds(grid, 'gridColumns'), ...trackIds(grid, 'gridRows'), ...layers]
  expect(new Set(ids.map((id) => JSON.stringify(id))).size).toBe(ids.length)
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

test('a grid inside an instance saves its track sizes on the tracks of its component layer', async () => {
  const graph = new SceneGraph()
  const page = graph.getPages()[0].id
  const component = graph.createNode('COMPONENT', page, { name: 'Holder', width: 200, height: 80 })
  graph.createNode('FRAME', component.id, {
    name: 'Inner grid',
    width: 200,
    height: 80,
    layoutMode: 'GRID',
    gridTemplateColumns: [...columns],
    gridTemplateRows: [...rows]
  })
  const instance = expectDefined(graph.createInstance(component.id, page, { name: 'Placed' }))
  const [copied] = graph.getChildren(instance.id)
  const wider = [{ sizing: 'FIXED', value: 90 }, columns[1]] as const
  graph.updateNode(copied.id, { gridTemplateColumns: [...wider] })
  recordInstanceOverride(graph, copied.id, ['gridTemplateColumns'])
  const reopened = await parseFigFile((await exportFigFile(graph)).slice().buffer)
  const [grid] = reopened.getChildren(layer(reopened, 'Placed').id)
  expect(grid).toMatchObject({ layoutMode: 'GRID', gridTemplateColumns: wider })
})

test('an instance sits in its own cell, whatever its component spans', async () => {
  const graph = makeGrid()
  const grid = layer(graph, 'Grid').id
  const component = graph.createNode('COMPONENT', grid, {
    name: 'Wide',
    gridPosition: spanningCell,
    gridChildHorizontalAlign: 'CENTER'
  })
  graph.createInstance(component.id, grid, {
    name: 'Narrow',
    gridPosition: secondCell,
    gridChildHorizontalAlign: 'AUTO'
  })
  const reopened = await parseFigFile((await exportFigFile(graph)).slice().buffer)
  expect(layer(reopened, 'Narrow')).toMatchObject({
    gridPosition: secondCell,
    gridChildHorizontalAlign: 'AUTO'
  })
})

test('an instance that hides layers of automatic rows stays a grid', async () => {
  const graph = new SceneGraph()
  const page = graph.getPages()[0].id
  const component = graph.createNode('COMPONENT', page, {
    name: 'Rows',
    width: 100,
    height: 90,
    layoutMode: 'GRID',
    gridTemplateColumns: [columns[1]],
    gridTemplateRows: [{ sizing: 'FIXED', value: 30 }],
    gridAutoTracks: 'ROWS'
  })
  for (let row = 1; row <= 3; row++) {
    const gridPosition = { column: 1, row, columnSpan: 1, rowSpan: 1 }
    graph.createNode('RECTANGLE', component.id, { name: `Row ${row}`, gridPosition })
  }
  const instance = expectDefined(graph.createInstance(component.id, page, { name: 'Shorter' }))
  for (const hidden of graph.getChildren(instance.id).slice(1)) {
    graph.updateNode(hidden.id, { visible: false })
    recordInstanceOverride(graph, hidden.id, ['visible'])
  }
  graph.updateNode(instance.id, { gridTemplateRows: [{ sizing: 'FIXED', value: 40 }] })
  recordInstanceOverride(graph, instance.id, ['gridTemplateRows'])
  const reopened = await parseFigFile((await exportFigFile(graph)).slice().buffer)
  const copy = layer(reopened, 'Shorter')
  expect(copy).toMatchObject({ layoutMode: 'GRID', gridAutoTracks: 'ROWS' })
  expect(copy.gridTemplateRows[0]).toEqual({ sizing: 'FIXED', value: 40 })
})
