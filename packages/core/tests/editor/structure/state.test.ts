import { afterEach, describe, expect, test } from 'bun:test'

import { fr, gridFrame, rect } from '#core-tests/helpers/layout'

import { createEditor as createBareEditor, type Editor } from '@open-pencil/core'
import { computeAllLayouts } from '@open-pencil/core/layout'
import { getLayerOverride, instanceLayerId } from '@open-pencil/scene-graph/instances'
import { getNodeOrThrow } from '@open-pencil/test-support/assert'

const editors: Editor[] = []

afterEach(() => {
  for (const editor of editors.splice(0)) editor.dispose()
})

function createEditor(): Editor {
  const editor = createBareEditor()
  editors.push(editor)
  return editor
}

describe('structure state actions', () => {
  test('a layer shown again in a grid takes its cell back from the one in it, and undo returns it', () => {
    const editor = createEditor()
    const { graph } = editor
    const grid = gridFrame(graph, editor.state.currentPageId, [fr(), fr()], [fr()], {
      width: 200,
      height: 100
    })
    const cell = { row: 1, column: 1, rowSpan: 1, columnSpan: 1 }
    const hidden = rect(graph, grid.id, 20, 10, { visible: false, gridPosition: cell })
    const other = rect(graph, grid.id, 20, 10, { gridPosition: { ...cell } })
    computeAllLayouts(graph)
    const places = () => [hidden, other].map(({ id }) => getNodeOrThrow(graph, id).x)

    editor.toggleNodeVisibility(hidden.id)
    expect(places()).toEqual([0, 100])
    editor.undoAction()
    expect([places()[1], getNodeOrThrow(graph, hidden.id).visible]).toEqual([0, false])
  })

  test('hiding a layer refits its group, and undo puts the group back', () => {
    const editor = createEditor()
    const page = editor.state.currentPageId
    const a = rect(editor.graph, page, 50, 50)
    const b = rect(editor.graph, page, 30, 30, { x: 100, y: 100 })
    editor.select([a.id, b.id])
    editor.groupSelected()
    const group = getNodeOrThrow(editor.graph, [...editor.state.selectedIds][0])
    const box = () => {
      const { x, y, width, height } = getNodeOrThrow(editor.graph, group.id)
      return [x, y, width, height]
    }
    expect(box()).toEqual([0, 0, 130, 130])

    editor.toggleNodeVisibility(b.id)
    expect(box()).toEqual([0, 0, 50, 50])
    editor.setNodeVisibility(a.id, false)
    expect(box()).toEqual([0, 0, 0, 0])

    editor.undo.undo()
    editor.undo.undo()
    expect(box()).toEqual([0, 0, 130, 130])
    expect(getNodeOrThrow(editor.graph, b.id)).toMatchObject({ x: 100, y: 100, visible: true })
  })

  test('toggleNodeVisibility reflows HUG auto-layout instance slots', async () => {
    const editor = createEditor()
    const page = editor.state.currentPageId
    const component = editor.graph.createNode('COMPONENT', page, {
      layoutMode: 'VERTICAL',
      primaryAxisSizing: 'HUG',
      counterAxisSizing: 'FIXED',
      width: 300,
      height: 1,
      itemSpacing: 0
    })
    rect(editor.graph, component.id, 300, 40, { name: 'Slot / Pinned at Top' })
    rect(editor.graph, component.id, 300, 74, { name: 'Slot / Content' })
    rect(editor.graph, component.id, 300, 40, { name: 'Slot / Pinned at Bottom' })
    const instance = editor.graph.createInstance(component.id, page)
    if (!instance) throw new Error('Expected instance')
    computeAllLayouts(editor.graph, page)

    const content = editor.graph
      .getChildren(instance.id)
      .find((child) => child.name === 'Slot / Content')
    const bottom = editor.graph
      .getChildren(instance.id)
      .find((child) => child.name === 'Slot / Pinned at Bottom')
    if (!content || !bottom) throw new Error('Expected instance slot children')

    editor.toggleNodeVisibility(content.id)

    expect(getNodeOrThrow(editor.graph, instance.id).height).toBe(80)
    expect(getNodeOrThrow(editor.graph, bottom.id).y).toBe(40)

    await Promise.resolve()

    expect(getNodeOrThrow(editor.graph, instance.id).height).toBe(80)
    expect(getNodeOrThrow(editor.graph, bottom.id).y).toBe(40)
  })

  test('hiding a layer inside an instance records the visibility it has after the change', () => {
    const editor = createEditor()
    const page = editor.state.currentPageId
    const component = editor.graph.createNode('COMPONENT', page, { width: 100, height: 100 })
    const shape = rect(editor.graph, component.id, 40, 40)
    const instance = editor.graph.createInstance(component.id, page)
    if (!instance) throw new Error('Expected instance')
    const copy = instanceLayerId(instance.id, [shape.id])

    editor.toggleNodeVisibility(copy)
    expect(getLayerOverride(editor.graph, getNodeOrThrow(editor.graph, copy), 'visible')).toBe(
      false
    )
    editor.undo.undo()
    editor.undo.redo()
    expect(getLayerOverride(editor.graph, getNodeOrThrow(editor.graph, copy), 'visible')).toBe(
      false
    )
  })
})
