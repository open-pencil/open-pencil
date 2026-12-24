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

import { captureClipboardSnapshot } from '#core/editor/clipboard/snapshot'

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

for (const inside of [false, true]) {
  const place = inside ? 'an instance' : 'a frame'
  test(`layers copied out of ${place} paste with their connector between them`, async () => {
    const editor = createEditor()
    try {
      const { graph } = editor
      const page = editor.state.currentPageId
      const holder = graph.createNode(inside ? 'COMPONENT' : 'FRAME', page, { width: 500 })
      // The connector is lowest, so it pastes before the layers it joins.
      const from = graph.createNode('RECTANGLE', holder.id, { width: 100, height: 100 })
      const to = graph.createNode('RECTANGLE', holder.id, { x: 400, width: 100, height: 100 })
      const connector = createConnector(graph, holder.id, {
        start: boundEndpoint(from.id),
        end: boundEndpoint(to.id)
      })
      graph.insertChildAt(connector.id, holder.id, 0)
      const copied = inside
        ? expectDefined(graph.createInstance(holder.id, page, { x: 1000 }))
        : holder
      const snapshot = captureClipboardSnapshot(graph, graph.getChildren(copied.id))
      editor.clearSelection()
      await editor.pasteSnapshot(snapshot)
      const [pasted, pastedFrom, pastedTo] = [...editor.state.selectedIds].map((id) =>
        expectDefined(graph.getNode(id))
      )
      expect(pasted.type).toBe('CONNECTOR')
      expect(pasted.connectorStart?.nodeId).toBe(pastedFrom.id)
      expect(pasted.connectorEnd?.nodeId).toBe(pastedTo.id)
    } finally {
      editor.dispose()
    }
  })
}

test('a connector copied with a main component joins the instance pasted for it', async () => {
  const editor = createEditor()
  try {
    const { graph } = editor
    const page = editor.state.currentPageId
    const component = graph.createNode('COMPONENT', page, { width: 100, height: 100 })
    const box = graph.createNode('RECTANGLE', page, { x: 400, width: 100, height: 100 })
    const connector = createConnector(graph, page, {
      start: boundEndpoint(component.id),
      end: boundEndpoint(box.id)
    })
    graph.insertChildAt(connector.id, page, 0)
    editor.select([connector.id, component.id, box.id])
    await editor.pasteSnapshot(captureClipboardSnapshot(graph, [connector, component, box]))
    const [pasted, instance, pastedBox] = [...editor.state.selectedIds].map((id) =>
      expectDefined(graph.getNode(id))
    )
    expect(instance).toMatchObject({ type: 'INSTANCE', componentId: component.id })
    expect(pasted.connectorStart?.nodeId).toBe(instance.id)
    expect(pasted.connectorEnd?.nodeId).toBe(pastedBox.id)
  } finally {
    editor.dispose()
  }
})

test('a connector copied with a main component joins the layer inside the instance pasted for it', async () => {
  const editor = createEditor()
  try {
    const { graph } = editor
    const page = editor.state.currentPageId
    const component = graph.createNode('COMPONENT', page, { width: 100, height: 100 })
    const inner = graph.createNode('RECTANGLE', component.id, { width: 50, height: 50 })
    const box = graph.createNode('RECTANGLE', page, { x: 400, width: 100, height: 100 })
    const connector = createConnector(graph, page, {
      start: boundEndpoint(inner.id),
      end: boundEndpoint(box.id)
    })
    await editor.pasteSnapshot(captureClipboardSnapshot(graph, [component, box, connector]))
    const [instance, , pasted] = [...editor.state.selectedIds].map((id) =>
      expectDefined(graph.getNode(id))
    )
    expect(instance.type).toBe('INSTANCE')
    expect(pasted.connectorStart?.nodeId).toBe(instance.childIds[0])
  } finally {
    editor.dispose()
  }
})

test('a connector inside a pasted instance keeps the ends of its component', async () => {
  const editor = createEditor()
  const other = createEditor()
  try {
    const { graph } = editor
    const page = editor.state.currentPageId
    const target = graph.createNode('COMPONENT', page, { x: 400, width: 100, height: 100 })
    const component = graph.createNode('COMPONENT', page, { width: 300, height: 100 })
    const from = graph.createNode('RECTANGLE', component.id, { width: 100, height: 100 })
    const connector = createConnector(graph, component.id, {
      start: boundEndpoint(from.id),
      end: boundEndpoint(target.id)
    })
    const instance = expectDefined(graph.createInstance(component.id, page, { y: 300 }))
    // A sync still waiting from these edits would put the component's ends back after the paste.
    await settle()
    const snapshot = captureClipboardSnapshot(graph, [instance, target])

    await editor.pasteSnapshot(snapshot)
    const [pastedId] = editor.state.selectedIds
    const [, copy] = graph.getChildren(pastedId)
    expect(copy.connectorStart).toEqual(connector.connectorStart)
    expect(copy.connectorEnd).toEqual(connector.connectorEnd)

    // Another document gets the component along with the instance, and new ids for both.
    await other.pasteSnapshot(snapshot)
    const [foreignId] = other.state.selectedIds
    const foreign = expectDefined(other.graph.getNode(foreignId))
    const definition = other.graph.getChildren(expectDefined(foreign.componentId))[1]
    const [, foreignCopy] = other.graph.getChildren(foreignId)
    expect(definition.type).toBe('CONNECTOR')
    expect(foreignCopy.connectorStart).toEqual(definition.connectorStart)
    expect(foreignCopy.connectorEnd).toEqual(definition.connectorEnd)
    expect(other.graph.getNode(definition.connectorStart?.nodeId ?? '')).toBeDefined()
  } finally {
    editor.dispose()
    other.dispose()
  }
})
