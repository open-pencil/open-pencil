import { describe, expect, test } from 'bun:test'

import { createEditor } from '@open-pencil/core'
import { computeLayout } from '@open-pencil/core/layout'
import { getNodeOrThrow } from '@open-pencil/test-support/assert'

function barInHugColumn() {
  const editor = createEditor()
  const page = editor.graph.getPages()[0]
  const column = editor.graph.createNode('FRAME', page.id, {
    layoutMode: 'VERTICAL',
    primaryAxisSizing: 'HUG',
    counterAxisSizing: 'FIXED',
    width: 271,
    height: 1
  })
  const bar = editor.graph.createNode('RECTANGLE', column.id, { width: 1, height: 255 })
  computeLayout(editor.graph, column.id)
  const columnHeight = () => getNodeOrThrow(editor.graph, column.id).height
  return { editor, bar, columnHeight }
}

describe('rotation relays out the auto layout around the layer', () => {
  test('rotateNodes, its undo and its redo', () => {
    const { editor, bar, columnHeight } = barInHugColumn()
    expect(columnHeight()).toBe(255)

    editor.rotateNodes([bar.id], 90)
    expect(columnHeight()).toBe(1)

    editor.undoAction()
    expect(columnHeight()).toBe(255)

    editor.redoAction()
    expect(columnHeight()).toBe(1)
  })

  test('undo and redo of a committed rotation', () => {
    const { editor, bar, columnHeight } = barInHugColumn()
    editor.updateNode(bar.id, { rotation: 90 })
    editor.commitRotation(bar.id, 0)
    expect(columnHeight()).toBe(1)

    editor.undoAction()
    expect(getNodeOrThrow(editor.graph, bar.id).rotation).toBe(0)
    expect(columnHeight()).toBe(255)

    editor.redoAction()
    expect(getNodeOrThrow(editor.graph, bar.id).rotation).toBe(90)
    expect(columnHeight()).toBe(1)
  })
})
