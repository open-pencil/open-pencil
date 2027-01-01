import { describe, expect, spyOn, test } from 'bun:test'

import { SceneGraph, type SceneNode } from '@open-pencil/scene-graph'

import { computeAllLayouts, computeLayout } from '#core/layout'

const ROW_HEIGHT = 20

type AddRow = (graph: SceneGraph, listId: string, saved: Partial<SceneNode>) => void

const addFrame: AddRow = (graph, listId, saved) => {
  const row = graph.createNode('FRAME', listId, {
    layoutMode: 'HORIZONTAL',
    primaryAxisSizing: 'HUG',
    counterAxisSizing: 'HUG',
    width: 10,
    height: ROW_HEIGHT,
    ...saved
  })
  graph.createNode('RECTANGLE', row.id, { width: 10, height: ROW_HEIGHT })
}

const addGrowingText: AddRow = (graph, listId, saved) => {
  graph.createNode('TEXT', listId, {
    text: 'Row',
    textAutoResize: 'HEIGHT',
    layoutGrow: 1,
    width: 10,
    height: ROW_HEIGHT,
    ...saved
  })
}

/** Layer lookups one more layout takes of a list of `count` rows that is laid out already. */
function lookupsToLayOut(count: number, addRow: AddRow, saved: boolean): number {
  const graph = new SceneGraph()
  const page = graph.getPages()[0].id
  const list = graph.createNode('FRAME', page, {
    layoutMode: 'VERTICAL',
    width: 200,
    height: count * ROW_HEIGHT
  })
  for (let index = 0; index < count; index++) {
    const place = { x: 0, y: index * ROW_HEIGHT, width: 10, height: ROW_HEIGHT }
    addRow(graph, list.id, saved ? { derivedLayout: place } : {})
  }
  computeAllLayouts(graph, page)
  const lookup = spyOn(graph.nodes, 'get')
  computeAllLayouts(graph, page)
  return lookup.mock.calls.length
}

describe('whether saved sizes fill a list', () => {
  test.each<[string, AddRow, boolean]>([
    ['auto layout rows', addFrame, false],
    ['auto layout rows with saved sizes', addFrame, true],
    ['growing text with saved sizes', addGrowingText, true]
  ])('twice the %s take twice the work to lay out', (_, addRow, saved) => {
    const [once, twice] = [50, 100].map((count) => lookupsToLayOut(count, addRow, saved))
    // A few lookups are for the page and the list, however many rows there are.
    expect(twice).toBeLessThanOrEqual(once * 2)
  })

  /** A list its rows fill, with the sizes a .fig file saved for the rows `isSaved` picks. */
  function savedList(addRows: AddRow[], isSaved: (row: SceneNode) => boolean = () => true) {
    const graph = new SceneGraph()
    const list = graph.createNode('FRAME', graph.getPages()[0].id, {
      layoutMode: 'VERTICAL',
      width: 200,
      height: addRows.length * ROW_HEIGHT
    })
    for (const addRow of addRows) addRow(graph, list.id, {})
    const rows = graph.getChildren(list.id)
    graph.applyImportedStateDuring(() => {
      for (const node of rows.filter(isSaved)) {
        graph.updateNode(node.id, {
          source: { ...node.source, format: 'fig', id: node.id },
          derivedLayout: { x: node.x, y: node.y, width: node.width, height: node.height }
        })
      }
    })
    return { graph, list, rows }
  }

  test('is asked again once a turned row resizes', () => {
    const { graph, list, rows } = savedList(
      [
        addGrowingText,
        (listGraph, listId) => addFrame(listGraph, listId, { rotation: 90 }),
        addGrowingText
      ],
      (row) => row.type === 'TEXT'
    )
    graph.updateNode(rows[1].childIds[0], { height: 5 })

    computeLayout(graph, list.id)

    // Laid out alone, the list answers for the text above before the turned row resizes. Laying it
    // out again gives both texts 25; this checks only that the text below gets a new answer.
    expect(rows.map((row) => row.height)).toEqual([ROW_HEIGHT, 5, 30])
  })

  test('is asked again once a row no longer keeps its saved layout', () => {
    const { graph, list, rows } = savedList([
      addFrame,
      (listGraph, listId) => addGrowingText(listGraph, listId, { textAutoResize: 'NONE' }),
      (listGraph, listId) =>
        addFrame(listGraph, listId, {
          layoutMode: 'VERTICAL',
          primaryAxisSizing: 'FIXED',
          layoutGrow: 1
        })
    ])
    graph.updateNode(rows[0].childIds[0], { height: 5 })

    computeLayout(graph, list.id)

    // Laid out alone, the list answers for the first row before that row stops keeping its layout.
    // The last row would keep its saved size if it took that answer.
    expect(rows.map((row) => row.height)).toEqual([ROW_HEIGHT, 30, 10])
  })
})
