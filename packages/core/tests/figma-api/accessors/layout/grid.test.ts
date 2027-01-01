import { describe, expect, test } from 'bun:test'

import { createAPI } from '#core-tests/helpers/figma-api'

import type { FigmaAPI, FigmaFrameNode, FigmaNodeProxy } from '@open-pencil/core/figma-api'

import { graphOf } from '#core/figma-api/graph'

// What Figma desktop answered for the same scripts (2026-12-23).

function gridFrame(api: FigmaAPI, rows = 2, columns = 2): FigmaFrameNode {
  const grid = api.createFrame()
  grid.resize(400, 300)
  grid.layoutMode = 'GRID'
  grid.gridRowCount = rows
  grid.gridColumnCount = columns
  return grid
}

function box(api: FigmaAPI): FigmaNodeProxy {
  const rectangle = api.createRectangle()
  rectangle.resize(20, 10)
  return rectangle
}

function fill(
  api: FigmaAPI,
  grid: Pick<FigmaFrameNode, 'appendChild'>,
  count: number
): FigmaNodeProxy[] {
  return Array.from({ length: count }, () => {
    const child = box(api)
    grid.appendChild(child)
    return child
  })
}

const cell = (node: FigmaNodeProxy) => [node.gridRowAnchorIndex, node.gridColumnAnchorIndex]
const sizes = (tracks: readonly { type: string; value?: number }[]) =>
  tracks.map(({ type, value }) => `${type}:${value}`)

describe('grid tracks', () => {
  test('a frame becomes a grid of two equal rows and columns, and more where its layers need them', () => {
    const api = createAPI()
    const grid = api.createFrame()
    expect([grid.gridRowCount, grid.gridColumnCount, grid.gridRowSizes]).toEqual([0, 0, []])
    grid.layoutMode = 'GRID'
    expect([grid.gridRowCount, grid.gridColumnCount]).toEqual([2, 2])
    expect(sizes(grid.gridColumnSizes)).toEqual(['FLEX:1', 'FLEX:1'])

    const full = api.createFrame()
    fill(api, full, 5)
    full.layoutMode = 'GRID'
    expect([full.gridRowCount, full.gridColumnCount]).toEqual([3, 2])
  })

  test('new tracks copy the last, and only empty ones can go', () => {
    const api = createAPI()
    const grid = gridFrame(api, 1, 1)
    grid.gridRowSizes = [{ type: 'FIXED', value: 40 }]
    grid.gridRowCount = 3
    expect(sizes(grid.gridRowSizes)).toEqual(['FIXED:40', 'FIXED:40', 'FIXED:40'])
    const [first, second] = fill(api, grid, 2)
    second.setGridChildPosition(2, 0)
    grid.gridRowCount = 2
    expect([cell(first), cell(second)]).toEqual([
      [0, 0],
      [1, 0]
    ])
    expect(() => {
      grid.gridRowCount = 1
    }).toThrow('in set_gridRowCount: Cannot set grid row count: Cannot delete occupied row/column')
  })

  test('fewer columns reflow the layers into more rows', () => {
    const api = createAPI()
    const grid = gridFrame(api, 2, 3)
    const children = fill(api, grid, 5)
    grid.gridColumnCount = 2
    expect(grid.gridRowCount).toBe(3)
    expect(children.map(cell)).toEqual([
      [0, 0],
      [0, 1],
      [1, 0],
      [1, 1],
      [2, 0]
    ])
  })

  test('a track read from the grid changes it when set', () => {
    const api = createAPI()
    const grid = gridFrame(api, 1, 2)
    const [column] = grid.gridColumnSizes
    column.type = 'FIXED'
    expect(sizes(grid.gridColumnSizes)).toEqual(['FIXED:200', 'FLEX:1'])
    column.value = 90
    expect(sizes(grid.gridColumnSizes)).toEqual(['FIXED:90', 'FLEX:1'])
  })

  test('a share made fixed keeps the size it has inside the padding and the stroke', () => {
    const api = createAPI()
    const grid = gridFrame(api, 1, 2)
    grid.resize(200, 100)
    grid.strokes = [{ type: 'SOLID', color: { r: 0, g: 0, b: 0 } }]
    grid.strokeWeight = 10
    grid.strokeAlign = 'INSIDE'
    grid.strokesIncludedInLayout = true
    grid.gridColumnSizes[0].type = 'FIXED'
    expect(sizes(grid.gridColumnSizes)).toEqual(['FIXED:90', 'FLEX:1'])
  })

  test('refuses more tracks than layout takes', () => {
    const grid = gridFrame(createAPI())
    expect(() => {
      grid.gridRowCount = 1e9
    }).toThrow('Too big: expected number to be <=1000')
  })

  test('refuses what Figma refuses, in its words', () => {
    const api = createAPI()
    const grid = gridFrame(api)
    const frame = api.createFrame()
    expect(() => {
      grid.gridRowCount = 0
    }).toThrow('Too small: expected number to be >=1')
    expect(() => {
      frame.gridRowCount = 2
    }).toThrow('Cannot set grid row count: No valid nodes to set track count for')
    expect(() => {
      grid.gridColumnSizes = [{ type: 'FLEX' }]
    }).toThrow('Grid track sizes must be the same length as the grid column count')
    expect(() => {
      grid.gridColumnGap = -1
    }).toThrow('Too small: expected number to be >=0')
  })
})

describe('grid cells', () => {
  test('appended layers take the first free cells and add a row once they are full', () => {
    const api = createAPI()
    const grid = gridFrame(api, 1, 2)
    const children = fill(api, grid, 3)
    expect(children.map(cell)).toEqual([
      [0, 0],
      [0, 1],
      [1, 0]
    ])
    expect(grid.gridRowCount).toBe(2)
    children[0].remove()
    const next = box(api)
    grid.appendChild(next)
    expect(cell(next)).toEqual([0, 0])
  })

  test('a layer appended again keeps its cell, and one that leaves has none', () => {
    const api = createAPI()
    const grid = gridFrame(api)
    const [first] = fill(api, grid, 2)
    grid.appendChild(first)
    expect(cell(first)).toEqual([0, 0])
    api.currentPage.appendChild(first)
    expect(cell(first)).toEqual([-1, -1])
  })

  test('appendChildAt and setGridChildPosition place a layer in a free cell of the grid', () => {
    const api = createAPI()
    const grid = gridFrame(api, 2, 3)
    grid.resize(300, 300)
    const child = box(api)
    grid.appendChildAt(child, 1, 2)
    expect(cell(child)).toEqual([1, 2])
    expect([grid.gridRowCount, grid.gridColumnCount]).toEqual([2, 3])
    expect([child.x, child.y]).toEqual([200, 150])
    child.setGridChildPosition(0, 1)
    expect(cell(child)).toEqual([0, 1])

    const other = box(api)
    expect(() => grid.appendChildAt(other, 0, 1)).toThrow(
      "in appendChildAt: Cannot append child to grid at specified position: Can't place child at this position because it is occupied by another node"
    )
    expect(() => grid.appendChildAt(other, 5, 0)).toThrow(
      'in appendChildAt: Column index 0 or row index 5 out of bounds for grid with 3 columns and 2 rows'
    )
    expect(() => child.setGridChildPosition(4, 0)).toThrow('it is out of bounds of the grid')
    expect(() => other.setGridChildPosition(0, 0)).toThrow('Node is not a grid child')
  })

  test('a cell another layer shows in is taken, also when that layer was never placed there', () => {
    const api = createAPI()
    const frame = api.createFrame()
    const [first, second] = fill(api, frame, 2)
    frame.layoutMode = 'GRID'
    expect(() => first.setGridChildPosition(0, 1)).toThrow('it is occupied by another node')
    first.setGridChildPosition(1, 0)
    expect([cell(first), cell(second)]).toEqual([
      [1, 0],
      [0, 1]
    ])
  })

  test('appendChildAt leaves layers never placed where they show', () => {
    const api = createAPI()
    const frame = api.createFrame()
    const [first, second] = fill(api, frame, 2)
    frame.layoutMode = 'GRID'
    frame.appendChildAt(first, 0, 0)
    expect([cell(first), cell(second)]).toEqual([
      [0, 0],
      [0, 1]
    ])
  })

  test('a span covers free cells inside the grid', () => {
    const api = createAPI()
    const grid = gridFrame(api)
    const [first, second] = fill(api, grid, 2)
    expect(() => {
      first.gridColumnSpan = 2
    }).toThrow('due to existing children in adjacent columns')
    second.setGridChildPosition(1, 1)
    first.gridColumnSpan = 2
    expect(first.gridColumnSpan).toBe(2)
    expect(() => {
      second.gridRowSpan = 2
    }).toThrow('in set_gridRowSpan: Row span exceeds grid row count')
  })

  test('alignment places a layer within its cell', () => {
    const api = createAPI()
    const grid = gridFrame(api, 1, 2)
    const [child] = fill(api, grid, 1)
    child.gridChildHorizontalAlign = 'CENTER'
    child.gridChildVerticalAlign = 'MAX'
    expect([child.x, child.y]).toEqual([90, 290])
  })

  test('a layer from another grid leaves its old cell behind and the others where they are', () => {
    const api = createAPI()
    const frame = api.createFrame()
    const children = fill(api, frame, 2)
    frame.layoutMode = 'GRID'
    const child = box(api)
    gridFrame(api, 3, 5).appendChildAt(child, 0, 0)
    frame.appendChild(child)
    expect([...children, child].map(cell)).toEqual([
      [0, 0],
      [0, 1],
      [1, 0]
    ])
    gridFrame(api, 3, 5).appendChildAt(child, 2, 4)
    frame.appendChild(child)
    expect([frame.gridRowCount, frame.gridColumnCount, cell(child)]).toEqual([2, 2, [1, 0]])
  })
})

describe('grid order and flow', () => {
  test('reorderRows moves the rows with their sizes and layers, and lists the moves', () => {
    const api = createAPI()
    const grid = gridFrame(api, 3, 1)
    grid.gridRowSizes = [{ type: 'FIXED', value: 10 }, { type: 'FLEX' }, { type: 'HUG' }]
    const children = fill(api, grid, 3)
    expect(grid.reorderRows({ fromIndices: [0], insertionIndex: 3 })).toEqual([{ from: 0, to: 2 }])
    expect(sizes(grid.gridRowSizes)).toEqual(['FLEX:1', 'HUG:1', 'FIXED:10'])
    expect(children.map(cell)).toEqual([
      [2, 0],
      [0, 0],
      [1, 0]
    ])
    expect(() => grid.reorderRows({ fromIndices: [4], insertionIndex: 0 })).toThrow(
      'fromIndices contains 4 which is out of range; must be in [0, 3)'
    )
  })

  test('automatic rows follow the layers', () => {
    const api = createAPI()
    const grid = gridFrame(api, 4, 2)
    const children = fill(api, grid, 3)
    grid.gridAutoTracks = 'ROWS'
    expect(grid.gridRowCount).toBe(2)
    children[2].remove()
    expect(grid.gridRowCount).toBe(1)
    expect(children[0].height).toBe(10)
    expect(() => {
      grid.gridRowCount = 3
    }).toThrow('cannot set grid row count manually while GridAutoTracks is set to ROWS')
  })

  test('layers that flow take cells in layer order, and keep them when they stop', () => {
    const api = createAPI()
    const grid = gridFrame(api, 2, 2)
    const [first, second] = fill(api, grid, 2)
    grid.gridItemsPositioning = 'ROW_AUTO_FLOW'
    grid.insertChild(0, second)
    expect([cell(first), cell(second)]).toEqual([
      [0, 1],
      [0, 0]
    ])
    expect([first.x, second.x]).toEqual([200, 0])
    expect(() => first.setGridChildPosition(1, 1)).toThrow('use parent.insertChild() instead')
    grid.gridItemsPositioning = 'MANUAL'
    expect(cell(first)).toEqual([0, 1])
  })

  test('an empty boolean takes no cell ahead of the layers layout places', () => {
    const api = createAPI()
    const grid = gridFrame(api, 1, 2)
    graphOf(api).createNode('BOOLEAN_OPERATION', grid.id, { width: 0, height: 0 })
    const [child] = fill(api, grid, 1)
    grid.gridItemsPositioning = 'ROW_AUTO_FLOW'
    expect([cell(child), child.x]).toEqual([[0, 0], 0])
  })

  test('a refused edit leaves a slot showing its component’s content', () => {
    const api = createAPI()
    const component = api.createComponent()
    const slot = component.createSlot()
    slot.layoutMode = 'GRID'
    slot.appendChild(api.createRectangle())
    slot.appendChild(api.createFrame())
    const instance = component.createInstance()
    const before = structuredClone(graphOf(api).getNode(instance.id)?.componentPropertyAssignments)
    const [child, frame] = instance.children[0].children
    expect(() => {
      child.gridColumnSpan = 9
    }).toThrow('Column span exceeds grid column count')
    expect(() => {
      Reflect.set(frame, 'gridAutoTracks', 'ROWS')
    }).toThrow("requires layoutMode === 'GRID'")
    expect(graphOf(api).getNode(instance.id)?.componentPropertyAssignments).toEqual(before)
    child.gridRowSpan = 2
    expect(instance.children[0].children[0].gridRowSpan).toBe(2)
    expect(graphOf(api).getNode(instance.id)?.componentPropertyAssignments).not.toEqual(before)
  })

  test('an instance takes its own track sizes and keeps its component’s cells', () => {
    const api = createAPI()
    const component = api.createComponent()
    component.layoutMode = 'GRID'
    component.appendChild(box(api))
    const instance = component.createInstance()
    instance.gridRowSizes = [{ type: 'FIXED', value: 5 }, { type: 'FLEX' }]
    expect(sizes(instance.gridRowSizes)).toEqual(['FIXED:5', 'FLEX:1'])
    instance.gridRowCount = 3
    const [child] = instance.children
    child.setGridChildPosition(1, 1)
    expect([instance.gridRowCount, cell(child)]).toEqual([2, [0, 0]])
    expect(() => {
      child.gridRowSpan = 2
    }).toThrow('This property cannot be overridden in an instance: grid-row-span')
    expect(() => {
      instance.gridAutoTracks = 'ROWS'
    }).toThrow('This property cannot be overridden in an instance: grid-auto-tracks')
  })
})

// Measured in Figma desktop on 2026-12-27.
describe('hidden layers in a grid', () => {
  test('take no cell, so others can have it and nothing makes room for them', () => {
    const api = createAPI()
    const grid = gridFrame(api, 1, 1)
    const [hidden] = fill(api, grid, 1)
    hidden.visible = false
    const [next] = fill(api, grid, 1)
    expect([grid.gridRowCount, cell(next)]).toEqual([1, [0, 0]])

    const rows = gridFrame(api, 3, 1)
    const [, last] = fill(api, rows, 2)
    last.visible = false
    rows.gridAutoTracks = 'ROWS'
    expect([rows.gridRowCount, cell(last)]).toEqual([1, [-1, 0]])
  })

  test('move with their column, and lose a cell the grid drops', () => {
    const api = createAPI()
    const grid = gridFrame(api, 1, 3)
    const [hidden] = fill(api, grid, 2)
    hidden.visible = false
    grid.reorderColumns({ fromIndices: [0], insertionIndex: 3 })
    expect(cell(hidden)).toEqual([0, 2])
    grid.gridColumnCount = 2
    expect(cell(hidden)).toEqual([0, -1])
  })

  test('take their cell back when shown, and move what is in it to the next free one', () => {
    const api = createAPI()
    const grid = gridFrame(api)
    const [other, hidden] = fill(api, grid, 2)
    hidden.visible = false
    other.setGridChildPosition(0, 1)
    hidden.visible = true
    expect([cell(other), cell(hidden)]).toEqual([
      [1, 0],
      [0, 1]
    ])
  })

  test('move themselves when shown under a layer that starts before them', () => {
    const api = createAPI()
    const grid = gridFrame(api)
    const [wide, hidden] = fill(api, grid, 2)
    hidden.visible = false
    wide.gridColumnSpan = 2
    hidden.visible = true
    expect([cell(wide), cell(hidden)]).toEqual([
      [0, 0],
      [1, 0]
    ])
  })

  test('add a row when shown in a full grid, and take the first free cell when theirs is gone', () => {
    const api = createAPI()
    const full = gridFrame(api, 1, 1)
    const [hidden] = fill(api, full, 1)
    hidden.visible = false
    const [other] = fill(api, full, 1)
    hidden.visible = true
    expect([full.gridRowCount, cell(hidden), cell(other)]).toEqual([2, [0, 0], [1, 0]])

    const narrowed = gridFrame(api, 1, 3)
    const [dropped] = fill(api, narrowed, 1)
    dropped.setGridChildPosition(0, 2)
    dropped.visible = false
    narrowed.gridColumnCount = 2
    dropped.visible = true
    expect([narrowed.gridColumnCount, cell(dropped)]).toEqual([2, [0, 0]])
  })
})

test('a copy of a layer in an instance lands beside it and leaves its cells and tracks alone', () => {
  const api = createAPI()
  const component = api.createComponent()
  component.layoutMode = 'GRID'
  fill(api, component, 2)
  const instance = component.createInstance()
  const graph = graphOf(api)
  const own = () => [
    graph.getNode(instance.id)?.gridTemplateRows,
    instance.children.slice(0, 2).map(({ id }) => graph.getNode(id)?.gridPosition)
  ]
  const before = structuredClone(own())
  const copy = instance.children[0].clone()
  expect(own()).toEqual(before)
  expect(copy.parent?.id).toBe(instance.parent?.id)
})
