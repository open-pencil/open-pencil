import { afterEach, describe, expect, test } from 'bun:test'

import type { Editor } from '@open-pencil/core'
import { slotPropertyId } from '@open-pencil/scene-graph/slots'

import { findInstanceDropTarget } from '#vue/shared/input/drop-target'

import { createMoveHarness, type MoveHarness } from './harness'

let editor: Editor

afterEach(() => editor.dispose())

/** An instance at 300, 0 whose slot fills it, in `parentId`, and a component at 600, 0. */
function setup(parentOf: (h: MoveHarness) => string = (h) => h.page) {
  const h = createMoveHarness()
  editor = h.editor
  const { graph } = editor
  const size = { width: 200, height: 200 }
  const card = h.node('COMPONENT', h.page, {
    ...size,
    y: 1000,
    componentPropertyDefinitions: [{ id: 'body', name: 'Body', type: 'SLOT', defaultValue: '' }]
  })
  h.node('FRAME', card.id, {
    ...size,
    componentPropertyReferences: [{ propertyId: 'body', field: 'SLOT_CONTENT' }]
  })
  const parentId = parentOf(h)
  const instance = graph.createInstance(card.id, parentId, { x: 300, y: 0 })
  const slot = instance && graph.getChildren(instance.id).find((node) => slotPropertyId(node))
  if (!slot) throw new Error('No slot')
  const item = h.node('COMPONENT', h.page, { x: 600, y: 0 })
  return { h, slot, item, parentId }
}

const INTO_SLOT: [[number, number], [number, number]] = [
  [620, 20],
  [400, 100]
]

describe('dragging a main component over the slot of an instance', () => {
  test('drops it on the page, where it can be, in one undo step', () => {
    const { h, slot, item } = setup()
    h.drag([item.id], ...INTO_SLOT)
    expect(h.parentOf(item.id)).toBe(h.page)
    expect(slot.childIds).toEqual([])
    expect(editor.graph.getAbsolutePosition(item.id)).toEqual({ x: 380, y: 80 })
    editor.undoAction()
    expect(editor.graph.getAbsolutePosition(item.id)).toEqual({ x: 600, y: 0 })
    editor.redoAction()
    expect(editor.graph.getAbsolutePosition(item.id)).toEqual({ x: 380, y: 80 })
  })

  test('drops it in the frame around the instance', () => {
    const { h, item, parentId } = setup(
      (harness) => harness.node('FRAME', harness.page, { width: 550, height: 300 }).id
    )
    h.drag([item.id], ...INTO_SLOT)
    expect(h.parentOf(item.id)).toBe(parentId)
  })

  test('keeps a frame that holds a component out too, and takes a plain layer', () => {
    const { h, slot, item } = setup()
    const wrap = h.node('FRAME', h.page, { x: 600, y: 300 })
    editor.graph.reparentNode(item.id, wrap.id)
    h.drag([wrap.id], [605, 305], [400, 100])
    expect(h.parentOf(wrap.id)).toBe(h.page)

    const box = h.node('RECTANGLE', h.page, { x: 600, y: 600 })
    h.drag([box.id], [620, 620], [330, 30])
    expect(h.parentOf(box.id)).toBe(slot.id)
  })

  // Recorded in Figma desktop 126: both stay on the page.
  test('keeps a rectangle dragged together with a component out', () => {
    const { h, slot, item } = setup()
    const box = h.node('RECTANGLE', h.page, { x: 600, y: 120 })
    h.drag([box.id, item.id], [620, 130], [400, 100])
    expect([h.parentOf(box.id), h.parentOf(item.id)]).toEqual([h.page, h.page])
    expect(slot.childIds).toEqual([])
  })

  test('an instance made by dropping a component from a panel goes into the slot', () => {
    const { slot, item } = setup()
    expect(findInstanceDropTarget(400, 100, editor, item.id)?.id).toBe(slot.id)
  })
})
