import { afterEach, beforeAll, describe, expect, test } from 'bun:test'

import { createEditor, type Editor } from '@open-pencil/core'
import { exportFigFile, parseFigFile } from '@open-pencil/core/io/formats/fig'
import { initCodec } from '@open-pencil/kiwi/fig/codec'
import type { SceneGraph, SceneNode } from '@open-pencil/scene-graph'
import { boundEndpoint, freeEndpoint } from '@open-pencil/scene-graph/connectors'
import {
  isInstanceLayerId,
  overriddenFields,
  recordInstanceOverride
} from '@open-pencil/scene-graph/instances'
import { slotPropertyId } from '@open-pencil/scene-graph/slots'
import { expectDefined } from '@open-pencil/test-support/assert'

import { FigmaAPI } from '#core/figma-api'
import { releaseFigArchive } from '#core/kiwi/fig/session/archive/access'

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

const editors: Editor[] = []

beforeAll(() => initCodec())

afterEach(() => {
  for (const editor of editors.splice(0)) {
    editor.dispose()
  }
})

function open(graph?: SceneGraph): Editor {
  const editor = createEditor({ graph })
  editors.push(editor)
  return editor
}

function layerNamed(graph: SceneGraph, name: string, root = graph.rootId): SceneNode {
  const layers = graph.flattenTree(root).map(({ node }) => node)
  return expectDefined(
    layers.find((node) => node.name === name),
    name
  )
}

function slotOf(graph: SceneGraph, instance: SceneNode): SceneNode {
  const layers = graph.flattenTree(instance.id).map(({ node }) => node)
  return expectDefined(
    layers.find((node) => slotPropertyId(node) !== undefined),
    'slot'
  )
}

const slotNames = (graph: SceneGraph, instance: SceneNode) =>
  graph.getChildren(slotOf(graph, instance).id).map(({ name }) => name)

/**
 * `Placed`, an instance of a component whose slot holds `Tray` and `Lamp`, on its own or inside
 * an instance of `Shelf`, with `Pebble` dropped between the two and `Crumb` into `Tray`.
 */
function filledSlot(place: 'page' | 'nested') {
  const editor = open()
  const { graph } = editor
  const pageId = editor.state.currentPageId
  const panel = graph.createNode('COMPONENT', pageId, {
    name: 'Panel',
    width: 200,
    height: 200,
    componentPropertyDefinitions: [
      { id: 'panel:body', name: 'Body', type: 'SLOT', defaultValue: '' }
    ]
  })
  const body = graph.createNode('FRAME', panel.id, {
    name: 'Body',
    width: 180,
    height: 180,
    componentPropertyReferences: [{ propertyId: 'panel:body', field: 'SLOT_CONTENT' }]
  })
  graph.createNode('FRAME', body.id, { name: 'Tray', width: 50, height: 50 })
  graph.createNode('RECTANGLE', body.id, { name: 'Lamp', width: 10, height: 10 })
  const shelf = graph.createNode('COMPONENT', pageId, { name: 'Shelf', width: 300, height: 300 })
  graph.createInstance(panel.id, shelf.id, { name: 'Nested' })
  const outer = expectDefined(
    graph.createInstance(place === 'page' ? panel.id : shelf.id, pageId, { name: 'Placed' })
  )
  const pebble = graph.createNode('RECTANGLE', pageId, { name: 'Pebble', width: 5, height: 5 })
  const crumb = graph.createNode('RECTANGLE', pageId, { name: 'Crumb', width: 5, height: 5 })
  editor.reorderChildWithUndo(pebble.id, slotOf(graph, outer).id, 1)
  editor.reparentNodes([crumb.id], layerNamed(graph, 'Tray', outer.id).id)
  editor.undo.clear()
  const instance = place === 'page' ? outer : layerNamed(graph, 'Nested', outer.id)
  return { editor, graph, pageId, outer, instance }
}

function detachWithCommand(editor: Editor, instanceId: string): void {
  editor.select([instanceId])
  editor.detachInstance()
}

function detachFromScript(editor: Editor, instanceId: string): void {
  editor.recordEdit({ label: 'Script' }, () => {
    const node = expectDefined(new FigmaAPI(editor.graph).getNodeById(instanceId))
    if (node.type !== 'INSTANCE') {
      throw new Error('Not an instance')
    }
    node.detachInstance()
  })
}

describe('detaching an instance with layers of its own in its slot', () => {
  test.each([
    ['an instance, with the command', 'page', detachWithCommand],
    ['a nested instance, with the command', 'nested', detachWithCommand],
    ['an instance, from a script', 'page', detachFromScript]
  ] as const)('undo and redo keep them there: %s', (_name, place, detach) => {
    const { editor, graph, instance, outer } = filledSlot(place)
    const slotId = slotOf(graph, instance).id
    const instanceId = instance.id
    const trayId = layerNamed(graph, 'Tray', outer.id).id
    const expectSlotFilled = () => {
      expect(graph.getNode(instanceId)?.type).toBe('INSTANCE')
      expect(graph.getChildren(slotId).map(({ name }) => name)).toEqual(['Tray', 'Pebble', 'Lamp'])
      expect(graph.getChildren(trayId).map(({ name }) => name)).toEqual(['Crumb'])
    }

    detach(editor, instanceId)
    const body = layerNamed(graph, 'Body', outer.id)
    const detachedNames = () => graph.getChildren(body.id).map(({ name }) => name)
    expect(body.id).not.toBe(slotId)
    expect(detachedNames()).toEqual(['Tray', 'Pebble', 'Lamp'])

    editor.undoAction()
    expectSlotFilled()
    editor.redoAction()
    expect(detachedNames()).toEqual(['Tray', 'Pebble', 'Lamp'])
    editor.undoAction()
    expectSlotFilled()
  })

  test.each([
    ['into the opened file', () => undefined],
    ['as a whole file', releaseFigArchive]
  ])('an undone detach saves them %s', async (_name, prepareSave) => {
    const reopen = async (graph: SceneGraph) =>
      parseFigFile((await exportFigFile(graph)).slice().buffer)
    const editor = open(await reopen(filledSlot('page').graph))
    const { graph } = editor
    detachWithCommand(editor, layerNamed(graph, 'Placed').id)
    editor.undoAction()

    prepareSave(graph)
    const saved = await reopen(graph)

    const placed = layerNamed(saved, 'Placed')
    expect(placed.type).toBe('INSTANCE')
    expect(slotNames(saved, placed)).toEqual(['Tray', 'Pebble', 'Lamp'])
    expect(layerNamed(saved, 'Crumb', placed.id).parentId).toBe(
      layerNamed(saved, 'Tray', placed.id).id
    )
  })

  test('undo leaves what someone else did to them meanwhile', () => {
    const { editor, graph, pageId, instance } = filledSlot('page')
    detachWithCommand(editor, instance.id)
    const bodyId = layerNamed(graph, 'Body', instance.id).id
    graph.runOutsideEdits(() => {
      graph.reparentNode(layerNamed(graph, 'Pebble').id, pageId)
      graph.createNode('RECTANGLE', bodyId, { name: 'Leaf', x: 7, y: 8 })
    })

    editor.undoAction()

    expect(layerNamed(graph, 'Pebble').parentId).toBe(pageId)
    expect(slotNames(graph, instance)).toEqual(['Tray', 'Lamp', 'Leaf'])
    expect(layerNamed(graph, 'Leaf')).toMatchObject({ x: 7, y: 8 })
  })

  test('undo puts a layer someone else deleted back behind the sibling it followed', () => {
    const { editor, graph, pageId, instance } = filledSlot('page')
    detachWithCommand(editor, instance.id)
    const bodyId = layerNamed(graph, 'Body', instance.id).id
    graph.runOutsideEdits(() => {
      graph.deleteNode(layerNamed(graph, 'Lamp', instance.id).id)
      graph.reparentNode(layerNamed(graph, 'Pebble').id, pageId)
      const moss = graph.createNode('RECTANGLE', bodyId, { name: 'Moss' })
      graph.insertChildAt(moss.id, bodyId, 0)
    })

    editor.undoAction()
    expect(slotNames(graph, instance)).toEqual(['Moss', 'Tray', 'Lamp'])
    editor.redoAction()
    editor.undoAction()
    expect(slotNames(graph, instance)).toEqual(['Moss', 'Tray', 'Lamp'])
  })

  const peerOrders: [name: string, order: string[]][] = [
    ['swaps the added layers', ['Tray', 'Leaf', 'Pebble', 'Lamp']],
    ["moves a layer of the component's to the front", ['Lamp', 'Tray', 'Pebble', 'Leaf']],
    ["moves an added layer behind the component's", ['Tray', 'Leaf', 'Lamp', 'Pebble']],
    ['turns the order around', ['Lamp', 'Leaf', 'Pebble', 'Tray']],
    ['adds a layer in between', ['Tray', 'Fern', 'Pebble', 'Leaf', 'Lamp']]
  ]

  function orderByPeer(graph: SceneGraph, parentId: string, names: readonly string[]): void {
    graph.runOutsideEdits(() => {
      for (const [index, name] of names.entries()) {
        const child =
          graph.getChildren(parentId).find((layer) => layer.name === name) ??
          graph.createNode('RECTANGLE', parentId, { name })
        graph.insertChildAt(child.id, parentId, index)
      }
    })
  }

  function slotWithTwoAdded(place: 'page' | 'nested') {
    const filled = filledSlot(place)
    const { editor, graph, pageId, instance, outer } = filled
    const leaf = graph.createNode('RECTANGLE', pageId, { name: 'Leaf' })
    editor.reorderChildWithUndo(leaf.id, slotOf(graph, instance).id, 2)
    editor.undo.clear()
    const body = () => layerNamed(graph, 'Body', outer.id)
    const names = () => graph.getChildren(body().id).map(({ name }) => name)
    expect(names()).toEqual(['Tray', 'Pebble', 'Leaf', 'Lamp'])
    return { ...filled, body, names }
  }

  describe.each([
    ['an instance', 'page'],
    ['a nested instance', 'nested']
  ] as const)('someone else, in the slot of %s,', (_name, place) => {
    test.each(peerOrders)('%s after the detach, and undo and redo keep it', (_name, order) => {
      const { editor, graph, instance, body, names } = slotWithTwoAdded(place)
      detachWithCommand(editor, instance.id)
      orderByPeer(graph, body().id, order)

      editor.undoAction()
      expect(names()).toEqual(order)
      editor.redoAction()
      expect(names()).toEqual(order)
      editor.undoAction()
      expect(names()).toEqual(order)
    })

    test.each(peerOrders)('%s after the undo, and redo keeps it', (_name, order) => {
      const { editor, graph, instance, body, names } = slotWithTwoAdded(place)
      detachWithCommand(editor, instance.id)
      editor.undoAction()
      orderByPeer(graph, body().id, order)

      editor.redoAction()
      expect(names()).toEqual(order)
    })
  })

  test("undo gives a slot the instance never edited its component's order back", () => {
    const { editor, graph, pageId } = filledSlot('page')
    const panel = layerNamed(graph, 'Panel')
    const untouched = expectDefined(graph.createInstance(panel.id, pageId, { name: 'Untouched' }))
    detachWithCommand(editor, untouched.id)
    orderByPeer(graph, layerNamed(graph, 'Body', untouched.id).id, ['Lamp', 'Tray'])

    editor.undoAction()

    expect(slotNames(graph, untouched)).toEqual(['Tray', 'Lamp'])
  })

  test('undo takes back an order the script gave the slot along with the detach', () => {
    const { editor, graph, instance, body, names } = slotWithTwoAdded('page')
    editor.recordEdit({ label: 'Script' }, () => {
      graph.detachInstance(instance.id)
      graph.insertChildAt(layerNamed(graph, 'Lamp', instance.id).id, body().id, 0)
    })

    editor.undoAction()
    expect(names()).toEqual(['Tray', 'Pebble', 'Leaf', 'Lamp'])
    editor.redoAction()
    expect(names()).toEqual(['Lamp', 'Tray', 'Pebble', 'Leaf'])
  })
})
