import { describe, expect, test } from 'bun:test'

import { createEditor, graphFromDocumentChange, isEmptyDocumentChange } from '@open-pencil/core'
import type { CommentThread } from '@open-pencil/scene-graph'
import { readComments, writeComments } from '@open-pencil/scene-graph/comments'
import { hasLayerOverride, setLayerOverride } from '@open-pencil/scene-graph/instances'
import { expectDefined } from '@open-pencil/test-support/assert'

import { captureDocumentChange } from '#core/editor/history/document-change'
import { reconcileVariableLayouts } from '#core/layout/variables'

function setup() {
  const editor = createEditor()
  const pageId = editor.state.currentPageId
  const card = editor.graph.createNode('FRAME', pageId, { name: 'Card', width: 200, height: 120 })
  const title = editor.graph.createNode('TEXT', card.id, { name: 'Title', text: 'Hello' })
  const badge = editor.graph.createNode('RECTANGLE', card.id, { name: 'Badge', width: 24 })
  const other = editor.graph.createNode('FRAME', pageId, { name: 'Other', x: 400 })
  return { editor, pageId, card, title, badge, other }
}

type Editor = ReturnType<typeof setup>['editor']

/** Every page, the document node, and the variables, as copies. */
function documentState(editor: Editor) {
  const { graph } = editor
  return {
    root: structuredClone(graph.getNode(graph.rootId)),
    pages: graph.getPages().map((page) => editor.snapshotPage(page.id)),
    variables: structuredClone(graph.variables),
    collections: structuredClone(graph.variableCollections)
  }
}

/** Records an edit, then checks that undo and redo bring back each side exactly. */
function roundTrip(editor: Editor, edit: () => void) {
  const before = documentState(editor)
  const finish = captureDocumentChange(editor.graph, editor.state.currentPageId)
  edit()
  const change = finish()
  const after = documentState(editor)

  editor.restoreDocumentChange(change, 'before')
  expect(documentState(editor)).toEqual(before)
  editor.restoreDocumentChange(change, 'after')
  expect(documentState(editor)).toEqual(after)
  return change
}

function thread(id: string, pageId: string): CommentThread {
  return {
    id,
    pageId,
    x: 0,
    y: 0,
    author: 'Ada',
    text: id,
    createdAt: '2026-10-08T10:00:00.000Z',
    updatedAt: '2026-10-08T10:00:00.000Z',
    resolved: false,
    replies: []
  }
}

describe('document changes', () => {
  test('undo and redo restore created, edited, and deleted layers', () => {
    const { editor, card, title, badge } = setup()
    roundTrip(editor, () => {
      editor.graph.updateNode(title.id, { text: 'Changed', x: 12 })
      editor.graph.deleteNode(badge.id)
      const added = editor.graph.createNode('FRAME', card.id, { name: 'Added' })
      editor.graph.createNode('TEXT', added.id, { name: 'Inner', text: 'New' })
    })
  })

  test('undo and redo restore moves, including nesting two layers the other way round', () => {
    const { editor, pageId, card, title, other } = setup()
    roundTrip(editor, () => {
      editor.graph.insertChildAt(title.id, other.id, 0)
      editor.graph.insertChildAt(other.id, pageId, 0)
    })
    roundTrip(editor, () => {
      editor.graph.reparentNode(other.id, card.id)
    })
    roundTrip(editor, () => {
      editor.graph.reparentNode(card.id, pageId)
      editor.graph.reparentNode(other.id, pageId)
      editor.graph.reparentNode(card.id, other.id)
    })
  })

  test('layers that survive a removed parent are moved back out first', () => {
    const { editor, pageId, card, other } = setup()
    roundTrip(editor, () => {
      const wrapper = editor.graph.createNode('FRAME', pageId, { name: 'Wrapper' })
      editor.graph.reparentNode(card.id, wrapper.id)
      editor.graph.reparentNode(other.id, wrapper.id)
    })
  })

  test('keeps only the fields a deleted layer does not start with, and restores it whole', () => {
    const { editor, card, title } = setup()
    const change = roundTrip(editor, () => editor.graph.deleteNode(card.id))

    const stored = expectDefined(
      change.deleted.find((layer) => layer.id === title.id),
      'stored title'
    )
    expect(stored).toMatchObject({ name: 'Title', text: 'Hello', type: 'TEXT' })
    // Defaults such as opacity and an empty effect list come back from `createNode`.
    expect(stored).not.toHaveProperty('opacity')
    expect(stored).not.toHaveProperty('effects')
  })

  test('keeps copies of only the layers the edit touched', () => {
    const { editor, pageId, card, title, badge, other } = setup()
    const finish = captureDocumentChange(editor.graph, pageId)
    editor.graph.updateNode(title.id, { text: 'Changed' })
    editor.graph.createNode('RECTANGLE', other.id, { name: 'New' })
    const change = finish()

    expect(change.updated.map((update) => update.id)).toEqual([title.id])
    expect(change.updated[0]?.fields?.after).toEqual({ text: 'Changed' })
    // Marking the field edited keeps that list, not the layer's whole source metadata.
    expect(change.updated[0]?.source?.after).toEqual({ editedFields: ['text'] })
    expect(change.updated[0]?.fig).toBeNull()
    expect(change.created.map((node) => node.name)).toEqual(['New'])
    expect(change.children.after.map((list) => list.id)).toEqual([other.id])

    // Undo edits the layers in place, leaving untouched ones as they are.
    const untouched = editor.graph.getNode(badge.id)
    const edited = editor.graph.getNode(title.id)
    editor.restoreDocumentChange(change, 'before')
    expect(editor.graph.getNode(badge.id)).toBe(expectDefined(untouched, 'badge'))
    expect(editor.graph.getNode(title.id)).toBe(expectDefined(edited, 'title'))
    expect(editor.graph.getNode(card.id)?.childIds).toEqual([title.id, badge.id])
  })

  test('an edit that changes nothing is empty', () => {
    const { editor, pageId } = setup()
    const finish = captureDocumentChange(editor.graph, pageId)
    expect(isEmptyDocumentChange(finish())).toBe(true)
  })

  test('builds standalone graphs of both sides of an edit', () => {
    const { editor, pageId, title, badge } = setup()
    const finish = captureDocumentChange(editor.graph, pageId)
    editor.graph.updateNode(title.id, { text: 'Changed' })
    editor.graph.deleteNode(badge.id)
    const change = finish()

    const before = expectDefined(graphFromDocumentChange(editor.graph, change, 'before'), 'before')
    const after = expectDefined(graphFromDocumentChange(editor.graph, change, 'after'), 'after')
    expect(before.getNode(title.id)?.text).toBe('Hello')
    expect(before.getNode(badge.id)?.name).toBe('Badge')
    expect(after.getNode(title.id)?.text).toBe('Changed')
    expect(after.getNode(badge.id)).toBeUndefined()
    // Building the past side leaves the document alone.
    expect(editor.graph.getNode(title.id)?.text).toBe('Changed')
    expect(editor.graph.getNode(badge.id)).toBeUndefined()
  })

  test('the past side of a move to another page keeps the layer on its first page', () => {
    const { editor, pageId, card } = setup()
    const second = editor.graph.addPage('Second')
    const finish = captureDocumentChange(editor.graph, pageId)
    editor.graph.reparentNode(card.id, second.id)
    const change = finish()

    const before = expectDefined(graphFromDocumentChange(editor.graph, change, 'before'), 'before')
    const after = expectDefined(graphFromDocumentChange(editor.graph, change, 'after'), 'after')
    expect(before.getNode(card.id)?.parentId).toBe(pageId)
    expect(before.getNode(pageId)?.childIds).toContain(card.id)
    expect(after.getNode(pageId)?.childIds).not.toContain(card.id)
  })

  test('the past side of removing the page the edit ran on brings that page back', () => {
    const { editor, pageId, card } = setup()
    editor.graph.addPage('Second')
    const finish = captureDocumentChange(editor.graph, pageId)
    editor.graph.deleteNode(pageId)
    const change = finish()

    const before = expectDefined(graphFromDocumentChange(editor.graph, change, 'before'), 'before')
    const after = expectDefined(graphFromDocumentChange(editor.graph, change, 'after'), 'after')
    expect(before.getNode(pageId)?.childIds).toContain(card.id)
    expect(after.getNode(pageId)).toBeUndefined()
  })

  test('a parent cycle in bad data does not hang recording', () => {
    const { editor, pageId, card, title } = setup()
    // Nothing in the graph's API makes a cycle; a damaged file can.
    expectDefined(editor.graph.getNode(card.id), 'card').parentId = title.id
    const finish = captureDocumentChange(editor.graph, pageId)
    editor.graph.updateNode(title.id, { text: 'Changed' })
    expect(isEmptyDocumentChange(finish())).toBe(false)
  })

  test('undo and redo restore layers on other pages', () => {
    const { editor } = setup()
    const second = editor.graph.addPage('Second')
    const card = editor.graph.createNode('FRAME', second.id, { name: 'Card' })
    const label = editor.graph.createNode('TEXT', card.id, { name: 'Label', text: 'Hi' })
    const change = roundTrip(editor, () => {
      editor.graph.updateNode(label.id, { text: 'Changed' })
      editor.graph.createNode('RECTANGLE', card.id, { name: 'Added' })
    })
    expect(change.pageIds).toEqual([second.id])
  })

  test('undo and redo restore a layer moved to another page', () => {
    const { editor, card } = setup()
    const second = editor.graph.addPage('Second')
    roundTrip(editor, () => editor.graph.reparentNode(card.id, second.id))
  })

  test('undo and redo restore added, renamed, moved, and removed pages', () => {
    const { editor, pageId } = setup()
    const second = editor.graph.addPage('Second')
    editor.graph.createNode('FRAME', second.id, { name: 'On second' })
    roundTrip(editor, () => {
      editor.graph.addPage('Added')
      editor.graph.updateNode(pageId, { name: 'Renamed' })
      editor.graph.insertChildAt(pageId, editor.graph.rootId, 1)
    })
    roundTrip(editor, () => editor.graph.deleteNode(second.id))
  })

  test('undo and redo restore variables, collections, and bindings', () => {
    const { editor, title } = setup()
    const collection = editor.graph.createCollection('Colors')
    const brand = editor.graph.createVariable('Brand', 'COLOR', collection.id, {
      r: 1,
      g: 0,
      b: 0,
      a: 1
    })
    roundTrip(editor, () => {
      const faded = editor.graph.createVariable('Faded', 'FLOAT', collection.id, 0.5)
      editor.graph.willChangeVariable(brand.id)
      brand.name = 'Primary'
      editor.graph.bindVariable(title.id, 'opacity', faded.id)
      // Bound to it, the layer takes its value, as the editor's binding does.
      reconcileVariableLayouts(editor.graph, { variables: [faded.id] })
    })
    roundTrip(editor, () => editor.graph.removeVariable(brand.id))
    roundTrip(editor, () => editor.graph.removeCollection(collection.id))
  })

  test('undoing and redoing a switch moves the removed copies of a nested instance with it', () => {
    const { editor, pageId } = setup()
    const { graph } = editor
    const badge = graph.createNode('COMPONENT', pageId, { name: 'Badge' })
    const extraId = graph.createNode('RECTANGLE', badge.id, { name: 'Extra' }).id
    const chips = graph.createNode('COMPONENT_SET', pageId, { name: 'Chip' })
    const [off, on] = ['State=Off', 'State=On'].map((name) => {
      const variant = graph.createNode('COMPONENT', chips.id, { name })
      graph.createInstance(badge.id, variant.id, { name: 'Badge' })
      return variant
    })
    const chip = expectDefined(graph.createInstance(off.id, pageId), 'chip')
    const extraCopy = () => graph.getChildren(graph.getChildren(chip.id)[0].id)[0]
    const opacity = 0.3
    graph.updateNode(extraCopy().id, { opacity })
    setLayerOverride(graph, extraCopy(), 'opacity', opacity)
    // A collaborator removes the layer and later puts it back, so no step here holds its copy.
    const removeExtra = () =>
      graph.runOutsideEdits(() => {
        graph.deleteNode(extraId)
        graph.syncInstances(badge.id)
      })
    const putExtraBack = () =>
      graph.runOutsideEdits(() => {
        graph.createNodeWithId(extraId, 'RECTANGLE', badge.id, { name: 'Extra' })
        graph.syncInstances(badge.id)
      })

    removeExtra()
    editor.recordEdit({ label: 'Switch' }, () => graph.swapInstanceComponent(chip.id, on.id))
    editor.undoAction()
    putExtraBack()
    expect(extraCopy().opacity).toBe(opacity)
    expect(hasLayerOverride(graph, extraCopy(), 'opacity')).toBe(true)

    removeExtra()
    editor.redoAction()
    putExtraBack()
    expect(extraCopy().opacity).toBe(opacity)
    expect(hasLayerOverride(graph, extraCopy(), 'opacity')).toBe(true)
  })

  test('a layer created and then edited is undone as created', () => {
    const { editor, pageId } = setup()
    const second = editor.graph.addPage('Second')
    const change = roundTrip(editor, () => {
      const added = editor.graph.createNode('FRAME', second.id, { name: 'New' })
      editor.graph.updateNode(added.id, { name: 'Renamed' })
      editor.graph.reparentNode(added.id, pageId)
    })
    expect(change.created.map((node) => node.name)).toEqual(['Renamed'])
    expect(change.updated).toEqual([])
  })

  test('a layer deleted and created again with its id is undone as updated', () => {
    const { editor, pageId, card, title, badge } = setup()
    const finish = captureDocumentChange(editor.graph, pageId)
    editor.graph.deleteNode(badge.id)
    editor.graph.createNodeWithId(badge.id, 'RECTANGLE', pageId, { opacity: 0.5 })
    const change = finish()
    expect(change.created).toEqual([])
    expect(change.updated.map((update) => update.id)).toContain(badge.id)
    editor.restoreDocumentChange(change, 'before')
    expect(editor.graph.getNode(badge.id)?.opacity).toBe(1)
    expect(editor.graph.getNode(badge.id)?.parentId).toBe(card.id)
    expect(editor.graph.getNode(card.id)?.childIds).toEqual([title.id, badge.id])
  })

  test('comments are never part of a change, and undo leaves them as they are', () => {
    const { editor, pageId } = setup()
    const { graph } = editor
    const finishComment = captureDocumentChange(editor.graph, pageId)
    writeComments(graph, [thread('first', pageId)])
    expect(isEmptyDocumentChange(finishComment())).toBe(true)

    // A step that renames the document and comments as it goes.
    const finish = captureDocumentChange(editor.graph, pageId)
    graph.updateNode(graph.rootId, { name: 'Renamed' })
    writeComments(graph, [thread('first', pageId), thread('second', pageId)])
    const change = finish()
    // Someone comments after the step.
    writeComments(graph, [
      thread('first', pageId),
      thread('second', pageId),
      thread('third', pageId)
    ])

    editor.restoreDocumentChange(change, 'before')
    expect(graph.getNode(graph.rootId)?.name).toBe('Document')
    expect(readComments(graph).map((entry) => entry.id)).toEqual(['first', 'second', 'third'])
    editor.restoreDocumentChange(change, 'after')
    expect(graph.getNode(graph.rootId)?.name).toBe('Renamed')
    expect(readComments(graph)).toHaveLength(3)
  })
})
