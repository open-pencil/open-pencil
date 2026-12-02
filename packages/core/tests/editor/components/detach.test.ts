import { expect, test } from 'bun:test'

import { createEditor } from '@open-pencil/core'
import { boundEndpoint, freeEndpoint } from '@open-pencil/scene-graph/connectors'
import {
  isInstanceLayerId,
  overriddenFields,
  recordInstanceOverride
} from '@open-pencil/scene-graph/instances'
import { expectDefined } from '@open-pencil/test-support/assert'

test('undoing a detach gives back the instance and the copies it held, under their ids', () => {
  const editor = createEditor()
  const page = editor.state.currentPageId
  const tag = editor.graph.createNode('COMPONENT', page, { name: 'Tag' })
  editor.graph.createNode('TEXT', tag.id, { name: 'Label', text: 'Tag' })
  const card = editor.graph.createNode('COMPONENT', page, { name: 'Card' })
  const nested = editor.graph.createInstance(tag.id, card.id)
  if (!nested) throw new Error('No nested tag')
  const [nestedLabel] = editor.graph.getChildren(nested.id)
  editor.graph.updateNode(nestedLabel.id, { text: 'Práctica guiada' })
  recordInstanceOverride(editor.graph, nestedLabel.id, ['text'])
  const instance = editor.graph.createInstance(card.id, page)
  if (!instance) throw new Error('No instance')
  const [tagCopy] = editor.graph.getChildren(instance.id)
  const [label] = editor.graph.getChildren(tagCopy.id)
  // Detaching renames the copies in place, so their ids are read before it.
  const ids = [tagCopy.id, label.id]
  // The detached frame's tag is an instance of its own, which keeps the label the card gave it.
  const detachedTag = () => {
    const [tagLayer] = editor.graph.getChildren(instance.id)
    const [labelLayer] = editor.graph.getChildren(tagLayer.id)
    expect(tagLayer.type).toBe('INSTANCE')
    expect(isInstanceLayerId(tagLayer.id)).toBe(false)
    expect(labelLayer.text).toBe('Práctica guiada')
    expect(overriddenFields(editor.graph, labelLayer).has('text')).toBe(true)
  }

  editor.select([instance.id])
  editor.detachInstance()
  expect(editor.graph.getNode(instance.id)?.type).toBe('FRAME')
  detachedTag()

  editor.undoAction()
  expect(editor.graph.getNode(instance.id)?.type).toBe('INSTANCE')
  expect(ids.map((id) => editor.graph.getNode(id)?.id)).toEqual(ids)
  expect(editor.graph.getNode(ids[1])?.text).toBe('Práctica guiada')

  editor.redoAction()
  expect(editor.graph.getNode(instance.id)?.type).toBe('FRAME')
  detachedTag()
})

test('an instance an undone detach brings back still follows its component', () => {
  const editor = createEditor()
  try {
    const page = editor.state.currentPageId
    const component = editor.graph.createNode('COMPONENT', page, { width: 10, height: 10 })
    const shape = editor.graph.createNode('RECTANGLE', component.id, { width: 4, height: 4 })
    const instance = expectDefined(
      editor.graph.createInstance(component.id, page, { x: 100 }),
      'instance'
    )

    editor.select([instance.id])
    editor.detachInstance()
    editor.undoAction()
    editor.graph.updateNode(shape.id, { opacity: 0.3 })
    editor.graph.syncInstancesTogether([component.id])

    const [copy] = editor.graph.getChildren(instance.id)
    expect(copy.opacity).toBe(0.3)
  } finally {
    editor.dispose()
  }
})

test('a connector ending on a layer of a detached instance follows it through undo and redo', () => {
  const editor = createEditor()
  const { graph } = editor
  const page = editor.state.currentPageId
  const card = graph.createNode('COMPONENT', page, { name: 'Card', width: 100, height: 100 })
  graph.createNode('RECTANGLE', card.id, { name: 'Box', width: 40, height: 40 })
  const instance = expectDefined(graph.createInstance(card.id, page, { x: 300 }))
  const box = graph.getChildren(instance.id)[0]
  const boxId = box.id
  const connector = graph.createNode('CONNECTOR', page, {
    connectorStart: boundEndpoint(boxId, 'LEFT'),
    connectorEnd: freeEndpoint(0, 0)
  })
  const endOf = () => graph.getNode(connector.id)?.connectorStart?.nodeId

  editor.select([instance.id])
  editor.detachInstance()
  expect(box.id).not.toBe(boxId)
  expect(endOf()).toBe(box.id)
  const detachedId = box.id

  editor.undoAction()
  expect(endOf()).toBe(boxId)
  editor.redoAction()
  expect(endOf()).toBe(detachedId)
  expect(graph.getNode(detachedId)).toBeDefined()
})
