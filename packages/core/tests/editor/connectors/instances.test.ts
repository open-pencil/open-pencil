import { expect, test } from 'bun:test'

import { createEditor } from '@open-pencil/core'
import type { SceneNode } from '@open-pencil/scene-graph'
import {
  boundEndpoint,
  connectorRouteEnds,
  createConnector,
  freeEndpoint,
  layoutConnector
} from '@open-pencil/scene-graph/connectors'
import { expectDefined } from '@open-pencil/test-support/assert'

type Editor = ReturnType<typeof createEditor>

const settle = () => Promise.resolve()

/** Where a connector's line starts and ends on the page. */
function drawn({ graph }: Editor, connector: SceneNode): number[] {
  const { start, end } = expectDefined(connectorRouteEnds(graph, connector))
  const parent = graph.getAbsolutePosition(expectDefined(connector.parentId))
  return [start, end].flatMap(({ x, y }) => [parent.x + x, parent.y + y])
}

function selected(editor: Editor): SceneNode {
  return expectDefined(editor.graph.getNode([...editor.state.selectedIds][0]))
}

test('a connector with free ends stays where it is drawn as it becomes part of a component', async () => {
  const editor = createEditor()
  try {
    const { graph } = editor
    const page = editor.state.currentPageId
    const box = graph.createNode('RECTANGLE', page, { x: 250, y: 300, width: 240, height: 240 })
    const connector = createConnector(graph, page, {
      start: freeEndpoint(480, 220),
      end: freeEndpoint(620, 400)
    })
    layoutConnector(graph, connector)
    await settle()
    const before = drawn(editor, connector)
    editor.select([box.id, connector.id])
    editor.createComponentFromSelection()
    await settle()
    const component = selected(editor)
    expect(component.type).toBe('COMPONENT')
    expect(connector.parentId).toBe(component.id)
    expect(drawn(editor, connector)).toEqual(before)

    editor.undoAction()
    await settle()
    const undone = expectDefined(graph.getNode(connector.id))
    expect(undone.parentId).toBe(page)
    expect(drawn(editor, undone)).toEqual(before)
    expect(undone.connectorStart?.position).toEqual({ x: 480, y: 220 })

    editor.redoAction()
    await settle()
    expect(drawn(editor, expectDefined(graph.getNode(connector.id)))).toEqual(before)
  } finally {
    editor.dispose()
  }
})

test("an instance draws its connector between its own layers, and follows the component's edits", async () => {
  const editor = createEditor()
  try {
    const { graph } = editor
    const page = editor.state.currentPageId
    const component = graph.createNode('COMPONENT', page, { x: 50, width: 500, height: 300 })
    const from = graph.createNode('RECTANGLE', component.id, { width: 100, height: 100 })
    const to = graph.createNode('RECTANGLE', component.id, { x: 400, width: 100, height: 100 })
    const connector = createConnector(graph, component.id, {
      start: boundEndpoint(from.id),
      end: boundEndpoint(to.id)
    })
    layoutConnector(graph, connector)
    const instance = expectDefined(graph.createInstance(component.id, page, { x: 1050, y: 700 }))
    await settle()
    const copy = () => graph.getChildren(instance.id)[2]
    const moved = () => {
      const [startX, startY, endX, endY] = drawn(editor, connector)
      return [startX + 1000, startY + 700, endX + 1000, endY + 700]
    }
    expect(drawn(editor, copy())).toEqual(moved())

    editor.updateNodeWithUndo(to.id, { y: 180 }, 'Move')
    await settle()
    await settle()
    expect(drawn(editor, connector)[3]).toBe(230)
    expect(drawn(editor, copy())).toEqual(moved())
  } finally {
    editor.dispose()
  }
})
