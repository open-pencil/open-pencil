import { afterEach, describe, expect, test } from 'bun:test'

import { disposeEditors, openEditor } from '#core-tests/helpers/open-editor'

import type { Editor } from '@open-pencil/core'
import type { SceneNode } from '@open-pencil/scene-graph'
import { ownsSlotContent, slotPropertyId } from '@open-pencil/scene-graph/slots'
import { expectDefined } from '@open-pencil/test-support/assert'

afterEach(disposeEditors)

/** A Card component whose `Body` slot holds `Default`, an instance of it, and a free layer. */
function setup() {
  const editor = openEditor()
  const pageId = editor.state.currentPageId
  const card = editor.graph.createNode('COMPONENT', pageId, {
    name: 'Card',
    componentPropertyDefinitions: [
      { id: 'card:body', name: 'Body', type: 'SLOT', defaultValue: '' }
    ]
  })
  editor.graph.createNode('TEXT', card.id, { name: 'Title', text: 'Title' })
  const body = editor.graph.createNode('FRAME', card.id, {
    name: 'Body',
    componentPropertyReferences: [{ propertyId: 'card:body', field: 'SLOT_CONTENT' }]
  })
  editor.graph.createNode('TEXT', body.id, { name: 'Default', text: 'Default' })
  const item = editor.graph.createNode('COMPONENT', pageId, { name: 'Item' })
  const instance = editor.graph.createInstance(card.id, pageId)
  if (!instance) throw new Error('No instance')
  const free = editor.graph.createNode('RECTANGLE', pageId, { name: 'Free' })
  const slot = editor.graph.getChildren(instance.id).find((child) => slotPropertyId(child))
  const title = editor.graph.getChildren(instance.id).find((child) => child.name === 'Title')
  if (!slot || !title) throw new Error('Missing instance layers')
  return { editor, pageId, card, item, instance, free, slot, title }
}

const names = (editor: Editor, node: SceneNode) =>
  editor.graph.getChildren(node.id).map((child) => child.name)

type SlotScene = ReturnType<typeof setup>

test.each<{ name: string; empty: (scene: SlotScene) => unknown }>([
  { name: 'resetting', empty: ({ editor, slot }) => editor.resetSlot(slot.id) },
  { name: 'clearing', empty: ({ editor, slot }) => editor.clearSlot(slot.id) },
  {
    name: 'swapping the instance to a component without',
    empty: ({ editor, instance, item }) => editor.graph.swapInstanceComponent(instance.id, item.id)
  }
])('$name a slot keeps aside the main component in it that an instance uses', ({ empty }) => {
  const scene = setup()
  const { editor, pageId, instance, slot } = scene
  const main = editor.graph.createNode('COMPONENT', pageId, { name: 'Pebble' })
  const use = expectDefined(editor.graph.createInstance(main.id, pageId))
  editor.reparentNodes([main.id], slot.id)
  empty(scene)
  expect(editor.graph.getNode(main.id)?.deletedFrom.slice(0, 2)).toEqual([pageId, instance.id])
  expect(editor.graph.getNode(use.id)?.componentId).toBe(main.id)
})

test('a swap deletes a slot component whose only instance sits in another dropped slot', () => {
  const editor = openEditor()
  const { graph } = editor
  const page = editor.state.currentPageId
  const slots = ['Head', 'Foot']
  const card = graph.createNode('COMPONENT', page, {
    name: 'Card',
    componentPropertyDefinitions: slots.map((name) => ({
      id: name,
      name,
      type: 'SLOT',
      defaultValue: ''
    }))
  })
  for (const name of slots) {
    graph.createNode('FRAME', card.id, {
      name,
      componentPropertyReferences: [{ propertyId: name, field: 'SLOT_CONTENT' }]
    })
  }
  const item = graph.createNode('COMPONENT', page, { name: 'Item' })
  const instance = expectDefined(graph.createInstance(card.id, page))
  const [head, foot] = graph.getChildren(instance.id)
  const main = graph.createNode('COMPONENT', page, { name: 'Pebble' })
  const use = expectDefined(graph.createInstance(main.id, page))
  editor.reparentNodes([main.id], head.id)
  editor.reparentNodes([use.id], foot.id)
  graph.swapInstanceComponent(instance.id, item.id)
  expect(graph.getNode(use.id)).toBeUndefined()
  expect(graph.getNode(main.id)).toBeUndefined()
})

describe('editing instance slots', () => {
  test('a shape created in a slot claims it, and the rest of the instance refuses one', () => {
    const { editor, instance, slot } = setup()
    editor.createShape('RECTANGLE', 0, 0, 10, 10, slot.id, 'Drawn')
    expect(names(editor, slot)).toContain('Drawn')
    expect(ownsSlotContent(editor.graph, slot, 'card:body')).toBe(true)

    const before = editor.graph.nodes.size
    expect(() => editor.createShape('RECTANGLE', 0, 0, 10, 10, instance.id)).toThrow()
    expect(editor.graph.nodes.size).toBe(before)
  })

  test('moving a layer into an untouched slot claims it, and one undo restores both', () => {
    const { editor, pageId, instance, free, slot } = setup()
    // As the canvas does: reparent on drop, then record the move.
    editor.undo.runBatch('Move', () => {
      editor.reparentNodes([free.id], slot.id)
      editor.commitMoveWithReparent(new Map([[free.id, { x: 0, y: 0, parentId: pageId }]]))
    })

    expect(names(editor, slot)).toEqual(['Default', 'Free'])
    expect(ownsSlotContent(editor.graph, slot)).toBe(true)
    expect(instance.componentPropertyAssignments).toEqual({ 'card:body': '' })

    editor.undo.undo()
    const restored = editor.graph.getChildren(instance.id).find((child) => slotPropertyId(child))
    if (!restored) throw new Error('Missing slot after undo')
    expect(names(editor, restored)).toEqual(['Default'])
    expect(editor.graph.getNode(free.id)?.parentId).toBe(pageId)
    expect(editor.graph.getNode(instance.id)?.componentPropertyAssignments).toEqual({})
  })

  test('the rest of an instance refuses layers', () => {
    const { editor, pageId, instance, free, title } = setup()
    expect(editor.reparentNodes([free.id], instance.id)).toBe(false)
    expect(editor.graph.getNode(free.id)?.parentId).toBe(pageId)
    expect(editor.acceptsChildren(instance.id)).toBe(false)
    expect(editor.acceptingParent(title.id)).toBe(pageId)
  })

  test('paste with the instance selected lands beside it, and with the slot selected inside it', async () => {
    const { editor, pageId, instance, free, slot } = setup()
    editor.select([free.id])
    const payload = await editor.prepareCopy()
    if (!payload.snapshot) throw new Error('Missing snapshot')
    editor.select([instance.id])
    await editor.pasteSnapshot(payload.snapshot)
    expect(editor.graph.getChildren(pageId).filter((node) => node.name === 'Free')).toHaveLength(2)
    editor.select([slot.id])
    await editor.pasteSnapshot(payload.snapshot)
    expect(names(editor, slot)).toEqual(['Default', 'Free'])
  })

  test('an instance whose slot holds two instances of one component still takes property edits', () => {
    const { editor, card, item, instance, slot } = setup()
    const titleSource = expectDefined(
      editor.graph.getChildren(card.id).find((child) => child.name === 'Title'),
      'component title'
    )
    editor.graph.updateNode(card.id, {
      componentPropertyDefinitions: [
        ...card.componentPropertyDefinitions,
        { id: 'card:title', name: 'Title', type: 'TEXT', defaultValue: 'Title' }
      ]
    })
    editor.graph.updateNode(titleSource.id, {
      componentPropertyReferences: [{ propertyId: 'card:title', field: 'TEXT' }]
    })
    editor.addInstanceToSlot(slot.id, item.id)
    editor.addInstanceToSlot(slot.id, item.id)

    editor.setInstanceComponentProperty(instance.id, 'card:title', 'Changed')

    const title = editor.graph.getChildren(instance.id).find((child) => child.name === 'Title')
    expect(title?.text).toBe('Changed')
  })

  test('reset, delete contents, and add instance are single undo steps', () => {
    const { editor, item, instance, slot } = setup()
    editor.clearSlot(slot.id)
    expect(names(editor, slot)).toEqual([])

    const added = expectDefined(editor.addInstanceToSlot(slot.id, item.id), 'added')
    expect(added && editor.graph.getNode(added)?.componentId).toBe(item.id)
    expect(names(editor, slot)).toEqual(['Item'])

    editor.resetSlot(slot.id)
    const current = () => {
      const frame = editor.graph.getChildren(instance.id).find((child) => slotPropertyId(child))
      if (!frame) throw new Error('Missing slot')
      return frame
    }
    expect(names(editor, current())).toEqual(['Default'])
    expect(editor.graph.getNode(instance.id)?.componentPropertyAssignments).toEqual({})

    editor.undo.undo()
    expect(names(editor, current())).toEqual(['Item'])
    editor.undo.undo()
    expect(names(editor, current())).toEqual([])
  })
  test('layers in the rest of an instance cannot be grouped or wrapped', () => {
    const { editor, instance, title } = setup()
    editor.select([title.id])
    editor.groupSelected()
    editor.wrapInAutoLayout()
    expect(editor.graph.getNode(title.id)?.parentId).toBe(instance.id)
  })

  test('grouping slot content claims the slot in the same undo step', () => {
    const { editor, instance, slot } = setup()
    const before = structuredClone(editor.graph.getNode(instance.id)?.componentPropertyAssignments)
    const [content] = editor.graph.getChildren(slot.id)
    editor.select([content.id])
    editor.groupSelected()
    expect(names(editor, slot)).toEqual(['Group 1'])

    editor.undo.undo()
    expect(names(editor, slot)).toEqual(['Default'])
    expect(editor.graph.getNode(instance.id)?.componentPropertyAssignments).toEqual(before)
  })

  test('duplicating slot content claims the slot in the same undo step', () => {
    const { editor, instance, slot } = setup()
    const [content] = editor.graph.getChildren(slot.id)
    editor.select([content.id])
    editor.duplicateSelected()
    expect(names(editor, slot)).toEqual(['Default', 'Default'])
    expect(ownsSlotContent(editor.graph, slot)).toBe(true)

    editor.undo.undo()
    expect(names(editor, slot)).toEqual(['Default'])
    expect(ownsSlotContent(editor.graph, slot)).toBe(false)
    expect(editor.graph.getNode(instance.id)?.componentPropertyAssignments).toEqual({})
    expect(editor.undo.canUndo).toBe(false)
  })

  test('dragging a layer into a slot in the layers panel claims it in the same undo step', () => {
    const { editor, pageId, free, slot } = setup()
    editor.reorderChildWithUndo(free.id, slot.id, 1)
    expect(names(editor, slot)).toEqual(['Default', 'Free'])
    expect(ownsSlotContent(editor.graph, slot)).toBe(true)

    editor.undo.undo()
    expect(editor.graph.getNode(free.id)?.parentId).toBe(pageId)
    expect(ownsSlotContent(editor.graph, slot)).toBe(false)
    expect(editor.undo.canUndo).toBe(false)
  })

  test('reordering slot content claims the slot in the same undo step', () => {
    const editor = openEditor()
    const pageId = editor.state.currentPageId
    const list = editor.graph.createNode('COMPONENT', pageId, {
      componentPropertyDefinitions: [
        { id: 'list:items', name: 'Items', type: 'SLOT', defaultValue: '' }
      ]
    })
    const items = editor.graph.createNode('FRAME', list.id, {
      componentPropertyReferences: [{ propertyId: 'list:items', field: 'SLOT_CONTENT' }]
    })
    editor.graph.createNode('TEXT', items.id, { name: 'First', text: 'First' })
    editor.graph.createNode('TEXT', items.id, { name: 'Second', text: 'Second' })
    const instance = expectDefined(editor.graph.createInstance(list.id, pageId))
    const slot = expectDefined(
      editor.graph.getChildren(instance.id).find((child) => slotPropertyId(child))
    )

    editor.setChildOrder(slot.id, [...slot.childIds].reverse())
    expect(names(editor, slot)).toEqual(['Second', 'First'])
    expect(ownsSlotContent(editor.graph, slot)).toBe(true)

    editor.undo.undo()
    const restored = expectDefined(
      editor.graph.getChildren(instance.id).find((child) => slotPropertyId(child))
    )
    expect(names(editor, restored)).toEqual(['First', 'Second'])
    expect(ownsSlotContent(editor.graph, restored)).toBe(false)
    expect(editor.undo.canUndo).toBe(false)
  })

  test('undoing an added instance restores the selection', () => {
    const { editor, item, slot, free } = setup()
    editor.select([free.id])
    const added = expectDefined(editor.addInstanceToSlot(slot.id, item.id), 'added')
    expect([...editor.state.selectedIds]).toEqual([added])
    editor.undo.undo()
    expect([...editor.state.selectedIds]).toEqual([free.id])
    editor.undo.redo()
    expect([...editor.state.selectedIds]).toEqual([added])
  })
  test('delete leaves the rest of an instance alone and claims a slot in one undo step', () => {
    const { editor, instance, slot, title } = setup()
    editor.select([title.id])
    editor.deleteSelected()
    expect(editor.graph.getNode(title.id)?.parentId).toBe(instance.id)

    const [content] = editor.graph.getChildren(slot.id)
    editor.select([content.id])
    editor.deleteSelected()
    expect(editor.graph.getChildren(slot.id)).toEqual([])
    expect(editor.graph.getNode(instance.id)?.componentPropertyAssignments).toEqual({
      'card:body': ''
    })
    editor.undo.undo()
    const restored = editor.graph.getChildren(instance.id).find((child) => slotPropertyId(child))
    expect(restored && names(editor, restored)).toEqual(['Default'])
    expect(editor.graph.getNode(instance.id)?.componentPropertyAssignments).toEqual({})
  })
})

test('reset slot content shows its bound paints in the instance’s mode', () => {
  const editor = openEditor()
  const { graph } = editor
  const pageId = editor.state.currentPageId
  const collection = graph.createCollection('Theme')
  const dark = expectDefined(graph.createMode(collection.id, 'Dark'), 'dark mode')
  const tone = graph.createVariable('Tone', 'COLOR', collection.id)
  tone.valuesByMode[collection.defaultModeId] = { r: 1, g: 0, b: 0, a: 1 }
  tone.valuesByMode[dark] = { r: 0, g: 0, b: 1, a: 1 }
  const card = graph.createNode('COMPONENT', pageId, {
    name: 'Card',
    componentPropertyDefinitions: [
      { id: 'card:body', name: 'Body', type: 'SLOT', defaultValue: '' }
    ]
  })
  const body = graph.createNode('FRAME', card.id, {
    name: 'Body',
    componentPropertyReferences: [{ propertyId: 'card:body', field: 'SLOT_CONTENT' }]
  })
  const swatch = graph.createNode('RECTANGLE', body.id, {
    name: 'Swatch',
    fills: [{ type: 'SOLID', color: { r: 0, g: 0, b: 0, a: 1 }, opacity: 1, visible: true }]
  })
  editor.bindVariable(swatch.id, 'fills/0/color', tone.id)
  const holder = graph.createNode('FRAME', pageId, {
    name: 'Holder',
    variableModes: { [collection.id]: dark }
  })
  const instance = expectDefined(graph.createInstance(card.id, holder.id), 'instance')
  const slot = expectDefined(
    graph.getChildren(instance.id).find((child) => slotPropertyId(child)),
    'slot'
  )
  editor.createShape('RECTANGLE', 0, 0, 10, 10, slot.id, 'Drawn')
  editor.resetSlot(slot.id)
  const copy = expectDefined(graph.getChildren(slot.id).find((child) => child.name === 'Swatch'))
  expect(copy.fills[0].color).toEqual({ r: 0, g: 0, b: 1, a: 1 })
})
