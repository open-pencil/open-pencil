import { expect, test } from 'bun:test'

import { createEditor } from '@open-pencil/core'
import { FigmaAPI } from '@open-pencil/core/figma-api'
import type { SceneGraph } from '@open-pencil/scene-graph'
import { boundEndpoint } from '@open-pencil/scene-graph/connectors'
import { getNodeOrThrow } from '@open-pencil/test-support/assert'

/** A Button component with a label on the first page, and an instance of it on a second. */
function buttonAndInstance() {
  const editor = createEditor()
  const { graph } = editor
  const page = editor.state.currentPageId
  const button = graph.createNode('COMPONENT', page, { name: 'Button', x: 40, y: 60 })
  graph.createNode('TEXT', button.id, { name: 'Label', text: 'Go' })
  const screens = graph.addPage('Screens')
  const instance = graph.createInstance(button.id, screens.id, { name: 'Use' })
  if (!instance) throw new Error('Missing instance')
  return { editor, graph, page, button, instance }
}

function pageOf(graph: SceneGraph, id: string): string | undefined {
  let node = graph.getNode(id)
  while (node?.parentId && node.parentId !== graph.rootId) node = graph.getNode(node.parentId)
  return node?.id
}

const internalPage = (graph: SceneGraph) =>
  graph.getPages(true).find((page) => page.internalOnly)?.id

test('deleting a used main component keeps it on the internal page, as Figma does', () => {
  const { editor, graph, page, button, instance } = buttonAndInstance()
  editor.select([button.id])
  editor.deleteSelected()
  const kept = getNodeOrThrow(graph, button.id)
  expect(pageOf(graph, kept.id)).toBe(internalPage(graph))
  expect(kept.deletedFrom).toEqual([page])
  expect([kept.x, kept.y]).toEqual([40, 60])
  expect(graph.getChildren(page)).toEqual([])
  expect(getNodeOrThrow(graph, instance.id).componentId).toBe(button.id)

  editor.undo.undo()
  expect(getNodeOrThrow(graph, button.id).parentId).toBe(page)
  expect(getNodeOrThrow(graph, button.id).deletedFrom).toEqual([])
  expect(graph.getChildren(button.id).map((node) => node.text)).toEqual(['Go'])

  editor.undo.redo()
  expect(pageOf(graph, button.id)).toBe(internalPage(graph))
})

test('a deleted frame keeps the used component set inside it whole', () => {
  const editor = createEditor()
  const { graph } = editor
  const page = editor.state.currentPageId
  const frame = graph.createNode('FRAME', page, { name: 'Panel' })
  const set = graph.createNode('COMPONENT_SET', frame.id, { name: 'Chip' })
  const small = graph.createNode('COMPONENT', set.id, { name: 'Size=Small' })
  const large = graph.createNode('COMPONENT', set.id, { name: 'Size=Large' })
  graph.createInstance(large.id, page, { name: 'Use' })
  editor.select([frame.id])
  editor.deleteSelected()
  expect(graph.getNode(frame.id)).toBeUndefined()
  const kept = getNodeOrThrow(graph, set.id)
  expect(pageOf(graph, kept.id)).toBe(internalPage(graph))
  expect(kept.deletedFrom).toEqual([page, frame.id])
  expect(graph.getChildren(set.id).map((node) => node.id)).toEqual([small.id, large.id])
})

test('a component only the deleted layers use is deleted with them', () => {
  const editor = createEditor()
  const { graph } = editor
  const frame = graph.createNode('FRAME', editor.state.currentPageId, { name: 'Holder' })
  const lonely = graph.createNode('COMPONENT', frame.id, { name: 'Lonely' })
  graph.createInstance(lonely.id, frame.id, { name: 'Inside' })
  editor.select([frame.id])
  editor.deleteSelected()
  expect(graph.getNode(lonely.id)).toBeUndefined()
  expect(internalPage(graph)).toBeUndefined()
})

test('the plugin API keeps a used main component when it is removed', () => {
  const { graph, button, instance } = buttonAndInstance()
  const figma = new FigmaAPI(graph)
  figma.getNodeById(button.id)?.remove()
  expect(pageOf(graph, button.id)).toBe(internalPage(graph))
  expect(figma.getNodeById(instance.id)?.type).toBe('INSTANCE')
})

test('a kept main component removed again keeps where it was first deleted from', () => {
  const { graph, page, button } = buttonAndInstance()
  const figma = new FigmaAPI(graph)
  figma.getNodeById(button.id)?.remove()
  figma.getNodeById(button.id)?.remove()
  expect(pageOf(graph, button.id)).toBe(internalPage(graph))
  expect(getNodeOrThrow(graph, button.id).deletedFrom).toEqual([page])
})

/** Connectors from the Button to a layer that stays and to one deleted with it. */
function connected() {
  const setup = buttonAndInstance()
  const { graph, page, button } = setup
  const stays = graph.createNode('RECTANGLE', page, { name: 'Stays' })
  const goes = graph.createNode('RECTANGLE', page, { name: 'Goes' })
  const link = (to: string) =>
    graph.createNode('CONNECTOR', page, {
      connectorStart: boundEndpoint(button.id),
      connectorEnd: boundEndpoint(to)
    }).id
  return { ...setup, goes, toStays: link(stays.id), toGoes: link(goes.id) }
}

test('a kept main component keeps its connectors to layers that stay', () => {
  const { editor, graph, button, goes, toStays, toGoes } = connected()
  editor.select([button.id, goes.id])
  editor.deleteSelected()
  expect(graph.getNode(toStays)).toBeDefined()
  expect(graph.getNode(toGoes)).toBeUndefined()
})

test('the plugin API keeps the connectors of a main component it keeps', () => {
  const { graph, button, toStays } = connected()
  new FigmaAPI(graph).getNodeById(button.id)?.remove()
  expect(graph.getNode(toStays)).toBeDefined()
})
