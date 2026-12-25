import { afterEach, expect, test } from 'bun:test'

import { createEditor } from '@open-pencil/core'
import { exportFigFile, parseFigFile } from '@open-pencil/core/io/formats/fig'
import { parseFigBuffer } from '@open-pencil/fig'
import { initCodec } from '@open-pencil/kiwi/fig/codec'
import { guidToString } from '@open-pencil/kiwi/fig/guid'
import { SceneGraph } from '@open-pencil/scene-graph'

import { serializeSceneGraph, deserializeSceneGraph } from '#core/kiwi/fig/parse/transfer'
import {
  recoverReaderPage,
  registerReaderRecovery,
  releaseReaderRecovery
} from '#core/kiwi/fig/session/document-state'
import { openReaderSession } from '#core/kiwi/fig/session/reader'

let opened: SceneGraph | undefined
afterEach(() => {
  if (opened) releaseReaderRecovery(opened)
  opened = undefined
})

/** A Button component on the first page and an instance of it on a second. */
function buttonDocument(): { graph: SceneGraph; button: string } {
  const graph = new SceneGraph()
  const button = graph.createNode('COMPONENT', graph.getPages()[0].id, { name: 'Button' })
  graph.createNode('TEXT', button.id, { name: 'Label', text: 'Go' })
  graph.createInstance(button.id, graph.addPage('Screens').id, { name: 'Use' })
  return { graph, button: button.id }
}

function deleteWithEditor(graph: SceneGraph, ids: string[]): void {
  const editor = createEditor({ graph })
  editor.select(ids)
  editor.deleteSelected()
}

const recordsOf = (bytes: Uint8Array) =>
  parseFigBuffer(bytes.slice().buffer as ArrayBuffer).nodeChanges

/** The Use instance's labels and the Button layer, once every page of the file is read. */
function reopen(bytes: Uint8Array) {
  const { session, graph } = openReaderSession(bytes.slice().buffer as ArrayBuffer, 'all')
  for (const page of session.pages) session.loadPage(page.id)
  const named = (name: string) => [...graph.getAllNodes()].find((node) => node.name === name)
  const use = named('Use')
  const button = named('Button')
  return {
    labels: use ? graph.getChildren(use.id).map((node) => node.text) : [],
    buttonParent: button?.parentId ? graph.getNode(button.parentId) : undefined,
    button
  }
}

test('a used main component deleted in OpenPencil saves as Figma keeps one', async () => {
  await initCodec()
  const { graph, button } = buttonDocument()
  deleteWithEditor(graph, [button])
  const records = recordsOf(await exportFigFile(graph))
  const symbol = records.find((record) => record.name === 'Button')
  const internal = records.find((record) => record.internalOnly)
  const firstPage = records.find((record) => record.type === 'CANVAS' && !record.internalOnly)
  expect(internal?.type).toBe('CANVAS')
  expect(symbol?.parentIndex?.guid).toEqual(internal?.guid)
  expect(symbol?.ancestorPathBeforeDeletion).toEqual(firstPage?.guid ? [firstPage.guid] : [])

  const { labels, buttonParent, button: reopened } = reopen(await exportFigFile(graph))
  expect(labels).toEqual(['Go'])
  expect(buttonParent?.internalOnly).toBe(true)
  expect(reopened?.deletedFrom).toEqual(firstPage?.guid ? [guidToString(firstPage.guid)] : [])
})

test('a save leaves out a deleted main component no instance uses any more', async () => {
  await initCodec()
  const { graph, button } = buttonDocument()
  deleteWithEditor(graph, [button])
  const use = [...graph.getAllNodes()].find((node) => node.name === 'Use')
  if (!use) throw new Error('Missing instance')
  deleteWithEditor(graph, [use.id])
  const records = recordsOf(await exportFigFile(graph))
  expect(records.some((record) => record.name === 'Button')).toBe(false)
})

test('a save leaves out a kept main component used only inside another unused one', async () => {
  await initCodec()
  const graph = new SceneGraph()
  const page = graph.getPages()[0].id
  const badge = graph.createNode('COMPONENT', page, { name: 'Badge' })
  const card = graph.createNode('COMPONENT', page, { name: 'Card' })
  graph.createInstance(badge.id, card.id, { name: 'Badge use' })
  const use = graph.createInstance(card.id, graph.addPage('Screens').id, { name: 'Card use' })
  if (!use) throw new Error('Missing instance')
  deleteWithEditor(graph, [badge.id, card.id])
  expect(graph.getNode(badge.id)?.deletedFrom).toEqual([page])
  deleteWithEditor(graph, [use.id])
  const records = recordsOf(await exportFigFile(graph))
  expect(records.some((record) => record.name === 'Card' || record.name === 'Badge')).toBe(false)
})

test('a save keeps a kept main component an instance inside another saved one uses', async () => {
  await initCodec()
  const graph = new SceneGraph()
  const page = graph.getPages()[0].id
  const screens = graph.addPage('Screens').id
  const badge = graph.createNode('COMPONENT', page, { name: 'Badge' })
  graph.createNode('TEXT', badge.id, { name: 'Mark', text: '!' })
  const card = graph.createNode('COMPONENT', page, { name: 'Card' })
  const icon = graph.createNode('COMPONENT', card.id, { name: 'Icon' })
  graph.createInstance(badge.id, card.id, { name: 'Badge use' })
  graph.createInstance(icon.id, screens, { name: 'Icon use' })
  const use = graph.createInstance(card.id, screens, { name: 'Card use' })
  if (!use) throw new Error('Missing instance')
  deleteWithEditor(graph, [badge.id, card.id])
  deleteWithEditor(graph, [use.id])
  const records = recordsOf(await exportFigFile(graph))
  const named = (name: string) => records.find((record) => record.name === name)
  expect(named('Card')).toBeDefined()
  expect(named('Badge')).toBeDefined()
  expect(named('Badge use')?.symbolData?.symbolID).toEqual(named('Badge')?.guid)
})

test.each(['all', 'first-page'] as const)(
  'a file opened with %s pages patches in a deleted main component as Figma keeps one',
  async (populate) => {
    await initCodec()
    const bytes = await exportFigFile(buttonDocument().graph)
    const graph = await parseFigFile(bytes.slice().buffer as ArrayBuffer, { populate })
    opened = graph
    const button = [...graph.getAllNodes()].find((node) => node.name === 'Button')
    if (!button) throw new Error('Missing component')
    deleteWithEditor(graph, [button.id])
    const saved = await exportFigFile(graph)
    const records = recordsOf(saved)
    const symbol = records.find((record) => record.name === 'Button')
    const internal = records.find((record) => record.internalOnly)
    expect(internal?.type).toBe('CANVAS')
    expect(symbol?.parentIndex?.guid).toEqual(internal?.guid)
    expect(symbol?.ancestorPathBeforeDeletion).toHaveLength(1)
    const { labels, buttonParent } = reopen(saved)
    expect(labels).toEqual(['Go'])
    expect(buttonParent?.internalOnly).toBe(true)
  }
)

test('a patched save follows a main component that undo and redo of its delete hide and show', async () => {
  await initCodec()
  const source = new SceneGraph()
  const page = source.getPages()[0].id
  const main = source.createNode('COMPONENT', page, { name: 'Button', x: 40, y: 60 })
  source.createNode('TEXT', main.id, { name: 'Label', text: 'Go' })
  source.addPage('Screens')
  const bytes = await exportFigFile(source)
  const graph = await parseFigFile(bytes.slice().buffer as ArrayBuffer, { populate: 'all' })
  opened = graph
  const button = [...graph.getAllNodes()].find((node) => node.name === 'Button')
  if (!button) throw new Error('Missing component')
  const editor = createEditor({ graph })
  editor.select([button.id])
  editor.deleteSelected()
  editor.undoAction()
  graph.runOutsideEdits(() =>
    graph.createInstance(button.id, graph.getPages()[1].id, { name: 'Use' })
  )
  for (let round = 0; round < 2; round++) {
    editor.redoAction()
    const hidden = reopen(await exportFigFile(graph))
    expect(hidden.labels).toEqual(['Go'])
    expect(hidden.buttonParent?.internalOnly).toBe(true)
    expect(hidden.button?.deletedFrom).toHaveLength(1)
    editor.undoAction()
    const shown = reopen(await exportFigFile(graph))
    expect(shown.labels).toEqual(['Go'])
    expect(shown.buttonParent?.name).toBe('Page 1')
    expect(shown.button?.deletedFrom).toEqual([])
    expect([shown.button?.x, shown.button?.y]).toEqual([40, 60])
  }
})

test('a patched save leaves out a kept main component once its last instance is deleted', async () => {
  await initCodec()
  const { graph: source, button } = buttonDocument()
  deleteWithEditor(source, [button])
  const bytes = await exportFigFile(source)
  const graph = await parseFigFile(bytes.slice().buffer as ArrayBuffer, { populate: 'all' })
  opened = graph
  const use = [...graph.getAllNodes()].find((node) => node.name === 'Use')
  if (!use) throw new Error('Missing instance')
  deleteWithEditor(graph, [use.id])
  const records = recordsOf(await exportFigFile(graph))
  expect(records.some((record) => record.name === 'Button' || record.name === 'Label')).toBe(false)
})

test('a patched save keeps a kept main component that a page not loaded yet uses', async () => {
  await initCodec()
  const { graph: source, button } = buttonDocument()
  source.createInstance(button, source.getPages()[0].id, { name: 'Here' })
  deleteWithEditor(source, [button])
  const bytes = await exportFigFile(source)
  const graph = await parseFigFile(bytes.slice().buffer as ArrayBuffer, { populate: 'first-page' })
  opened = graph
  const here = [...graph.getAllNodes()].find((node) => node.name === 'Here')
  if (!here) throw new Error('Missing instance')
  expect([...graph.getAllNodes()].some((node) => node.name === 'Use')).toBe(false)
  deleteWithEditor(graph, [here.id])
  const saved = await exportFigFile(graph)
  // The save asks the archive which pages use the component rather than loading them.
  expect([...graph.getAllNodes()].some((node) => node.name === 'Use')).toBe(false)
  const { labels, buttonParent } = reopen(saved)
  expect(labels).toEqual(['Go'])
  expect(buttonParent?.internalOnly).toBe(true)
})

/**
 * A file opened as the app opens one: the first page loaded off the main thread, the rest left
 * to a checkpoint. Its main component is then deleted while its instances' page is unloaded.
 */
async function openLazilyAndDeleteTheComponent() {
  await initCodec()
  const { graph: source } = buttonDocument()
  const bytes = (await exportFigFile(source)).slice().buffer as ArrayBuffer
  const backend = openReaderSession(bytes, 'first-page')
  const graph = deserializeSceneGraph(serializeSceneGraph(backend.graph))
  registerReaderRecovery(graph, bytes, structuredClone(backend.checkpoint()))
  opened = graph
  const button = graph.getChildren(graph.getPages()[0].id).find((node) => node.name === 'Button')
  if (!button) throw new Error('Missing component')
  deleteWithEditor(graph, [button.id])
  return { graph, screens: graph.getPages()[1].id }
}

test('a page loads after its instances’ main component is deleted', async () => {
  const { graph, screens } = await openLazilyAndDeleteTheComponent()
  expect(recoverReaderPage(graph, screens)).toBe(true)
  const [instance] = graph.getChildren(screens)
  expect(instance.name).toBe('Use')
  expect(graph.getChildren(instance.id).map((node) => node.text)).toEqual(['Go'])
  expect(graph.getChildren(graph.getPages()[0].id)).toEqual([])
})

test('a file saves after a main component is deleted before its instances’ page loads', async () => {
  const { graph } = await openLazilyAndDeleteTheComponent()
  expect(reopen(await exportFigFile(graph)).labels).toEqual(['Go'])
})
