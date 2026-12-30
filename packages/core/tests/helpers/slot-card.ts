import { expect } from 'bun:test'

import { createEditor, type Editor } from '@open-pencil/core'
import { FigmaAPI } from '@open-pencil/core/figma-api'
import { exportFigFile, parseFigFile } from '@open-pencil/core/io/formats/fig'
import type { SceneGraph, SceneNode } from '@open-pencil/scene-graph'
import { slotPropertyId } from '@open-pencil/scene-graph/slots'
import { expectDefined } from '@open-pencil/test-support/assert'

export type CardDocument = 'new' | 'opened'

const SLOT = 'card:body'

export function firstPage(graph: SceneGraph): string {
  return expectDefined(graph.getPages().at(0), 'first page').id
}

/** The first layer of that name on the page or under `rootId`. */
export function layerNamed(graph: SceneGraph, name: string, rootId = firstPage(graph)): SceneNode {
  const found = graph.flattenTree(rootId).find(({ node }) => node.name === name)
  return expectDefined(found?.node, name)
}

/** The slot frame under the page layer `name`. */
export function slotOf(graph: SceneGraph, name = 'Use'): SceneNode {
  const found = graph
    .flattenTree(layerNamed(graph, name).id)
    .find(({ node }) => slotPropertyId(node) !== undefined)
  return expectDefined(found?.node, `slot of ${name}`)
}

export const layersIn = (graph: SceneGraph, parentId: string) =>
  graph.flattenTree(parentId).map(({ node }) => `${node.type} ${node.name}`)

export async function reopen(graph: SceneGraph): Promise<SceneGraph> {
  const bytes = await exportFigFile(graph)
  return parseFigFile(bytes.slice().buffer)
}

const openEditors: Editor[] = []

/** An editor `disposeCardEditors` closes. */
export function openEditor(graph?: SceneGraph): Editor {
  const editor = createEditor({ graph })
  openEditors.push(editor)
  return editor
}

/** Closes the editors `cardEditor` and `openEditor` opened, for a suite's `afterEach`. */
export function disposeCardEditors(): void {
  for (const editor of openEditors.splice(0)) {
    editor.dispose()
  }
}

/**
 * A `Card` component whose slot holds `Default`, an instance `Use` of it, inside `depth` more
 * components, and a free component `Item`.
 */
export async function cardEditor(document: CardDocument = 'new', depth = 0): Promise<Editor> {
  const editor = openEditor()
  const { graph } = editor
  const page = firstPage(graph)
  const card = graph.createNode('COMPONENT', page, {
    name: 'Card',
    width: 100,
    height: 100,
    componentPropertyDefinitions: [{ id: SLOT, name: 'Body', type: 'SLOT', defaultValue: '' }]
  })
  const body = graph.createNode('FRAME', card.id, {
    name: 'Body',
    width: 80,
    height: 80,
    componentPropertyReferences: [{ propertyId: SLOT, field: 'SLOT_CONTENT' }]
  })
  graph.createNode('RECTANGLE', body.id, { name: 'Default', width: 10, height: 10 })
  let shown = card
  for (let level = 1; level <= depth; level++) {
    const outer = graph.createNode('COMPONENT', page, {
      name: `Outer ${level}`,
      y: level * 200,
      width: 120,
      height: 120
    })
    graph.createInstance(shown.id, outer.id, { name: `Held ${level}` })
    shown = outer
  }
  graph.createInstance(shown.id, page, { name: 'Use', x: 300 })
  graph.createNode('COMPONENT', page, { name: 'Item', x: 600, width: 20, height: 20 })
  return document === 'new' ? editor : openEditor(await reopen(graph))
}

/** Puts `Item` in a frame `Wrap` on the page. */
export function wrapItem(editor: Editor): SceneNode {
  const { graph } = editor
  const wrap = graph.createNode('FRAME', firstPage(graph), {
    name: 'Wrap',
    x: 600,
    y: 200,
    width: 40,
    height: 40
  })
  graph.reparentNode(layerNamed(graph, 'Item').id, wrap.id)
  return wrap
}

/** Makes a component set `Set` of two variants on the page. */
export function addComponentSet(editor: Editor): SceneNode {
  const { graph } = editor
  const page = firstPage(graph)
  const variants = ['State=On', 'State=Off'].map((name, index) =>
    graph.createNode('COMPONENT', page, {
      name,
      x: 600 + index * 40,
      y: 400,
      width: 20,
      height: 20
    })
  )
  editor.select(variants.map(({ id }) => id))
  editor.createComponentSetFromComponents()
  const [setId] = editor.state.selectedIds
  graph.updateNode(setId, { name: 'Set' })
  return expectDefined(graph.getNode(setId), 'set')
}

/** Puts `Wrap`, holding `Item`, in the main component's own slot, which its instances then show. */
export function fillMainSlot(editor: Editor): void {
  const { graph } = editor
  editor.reparentNodes([wrapItem(editor).id], slotOf(graph, 'Card').id)
  editor.flushComponentSync()
}

/** Puts a set `Set` in the main component's own slot, which its instances then show. */
export function putSetInMainSlot(editor: Editor): void {
  const { graph } = editor
  editor.reparentNodes([addComponentSet(editor).id], slotOf(graph, 'Card').id)
  editor.flushComponentSync()
}

/** A slot whose shown component holds an instance with a slot of its own, holding `Base` and `Second`. */
export async function nestedSlotCard() {
  const editor = await cardEditor()
  putPanelInItem(editor)
  const { graph } = editor
  graph.createNode('TEXT', slotOf(graph, 'Panel').id, { name: 'Second', text: 'Hi' })
  graph.syncInstances(layerNamed(graph, 'Panel').id)
  fillMainSlot(editor)
  const idOf = (name: string) => layerNamed(graph, name, layerNamed(graph, 'Use').id).id
  return { graph, figma: new FigmaAPI(graph), idOf }
}

/** Binds the text of a `Label` in `Item` to a property of `Item`. */
export function labelItem({ graph }: Editor): void {
  const item = layerNamed(graph, 'Item')
  graph.updateNode(item.id, {
    componentPropertyDefinitions: [
      { id: 'item:label', name: 'Label', type: 'TEXT', defaultValue: 'Hi' }
    ]
  })
  graph.createNode('TEXT', item.id, {
    name: 'Label',
    text: 'Hi',
    componentPropertyReferences: [{ propertyId: 'item:label', field: 'TEXT' }]
  })
}

/** Adds `Panel`, whose slot holds `Base`, and an instance `Panel use` of it to `Item`. */
export function putPanelInItem({ graph }: Editor): void {
  const panel = graph.createNode('COMPONENT', firstPage(graph), {
    name: 'Panel',
    y: 1200,
    width: 60,
    height: 60,
    componentPropertyDefinitions: [
      { id: 'panel:slot', name: 'Slot', type: 'SLOT', defaultValue: '' }
    ]
  })
  const slot = graph.createNode('FRAME', panel.id, {
    name: 'Panel slot',
    width: 40,
    height: 40,
    componentPropertyReferences: [{ propertyId: 'panel:slot', field: 'SLOT_CONTENT' }]
  })
  graph.createNode('RECTANGLE', slot.id, { name: 'Base', width: 10, height: 10 })
  graph.createInstance(panel.id, layerNamed(graph, 'Item').id, { name: 'Panel use' })
}

/** Puts a component `Sub` holding `Dot` in the slot of the main component `Panel`. */
export function putSubInPanel({ graph }: Editor): SceneNode {
  const panel = layerNamed(graph, 'Panel')
  const sub = graph.createNode('COMPONENT', slotOf(graph, 'Panel').id, {
    name: 'Sub',
    width: 10,
    height: 10
  })
  graph.createNode('RECTANGLE', sub.id, { name: 'Dot', width: 3, height: 3 })
  graph.syncInstances(panel.id)
  return sub
}

/** Moves `Use` into the slot of `Host use`, an instance of another component `Host`. */
export function putUseInHost(editor: Editor): void {
  const { graph } = editor
  const page = firstPage(graph)
  const host = graph.createNode('COMPONENT', page, {
    name: 'Host',
    y: 800,
    width: 300,
    height: 300,
    componentPropertyDefinitions: [
      { id: 'host:slot', name: 'Slot', type: 'SLOT', defaultValue: '' }
    ]
  })
  graph.createNode('FRAME', host.id, {
    name: 'Host slot',
    width: 280,
    height: 280,
    componentPropertyReferences: [{ propertyId: 'host:slot', field: 'SLOT_CONTENT' }]
  })
  graph.createInstance(host.id, page, { name: 'Host use', x: 400, y: 800 })
  editor.reparentNodes([layerNamed(graph, 'Use').id], slotOf(graph, 'Host use').id)
}

export const CARD_DOCUMENTS: CardDocument[] = ['new', 'opened']

/** The layers right on the page. */
export const pageLayers = (graph: SceneGraph) =>
  graph.getChildren(firstPage(graph)).map((node) => `${node.type} ${node.name}`)

/** Every layer of the page in order, as a user sees the layers panel. */
export const outline = (graph: SceneGraph) => layersIn(graph, firstPage(graph))

/** Runs `edit` and checks one undo takes it back and redo makes it again. */
export async function expectOneStep(editor: Editor, edit: () => void | Promise<void>) {
  const before = outline(editor.graph)
  await edit()
  const after = outline(editor.graph)
  editor.undoAction()
  expect(outline(editor.graph)).toEqual(before)
  editor.redoAction()
  expect(outline(editor.graph)).toEqual(after)
}

/** The clipboard after copying the layer of that name. */
export async function copied(editor: Editor, name: string) {
  editor.select([layerNamed(editor.graph, name).id])
  return expectDefined((await editor.prepareCopy()).snapshot, 'snapshot')
}

export const selectSlot = (editor: Editor) => editor.select([slotOf(editor.graph).id])
