import { expect, test } from 'bun:test'

import { populationPort } from '#core-tests/helpers/fig/population-worker'

import { createEditor } from '@open-pencil/core'
import { FigmaAPI } from '@open-pencil/core/figma-api'
import { exportFigFile, parseFigFile } from '@open-pencil/core/io/formats/fig'
import { createFigDocumentSession } from '@open-pencil/fig'
import { initCodec } from '@open-pencil/kiwi/fig/codec'
import { SceneGraph, type SceneNode } from '@open-pencil/scene-graph'

import { deserializeSceneGraph, serializeSceneGraph } from '#core/kiwi/fig/parse/transfer'
import {
  registerFigPopulationWorker,
  releaseFigPopulationWorker
} from '#core/kiwi/fig/population/client'
import { registerReaderRecovery } from '#core/kiwi/fig/session/document-state'
import { openReaderSession } from '#core/kiwi/fig/session/reader'

/** The GUIDs of the file's records, which its layers take, as the reader is told them. */
function figRecordIds(bytes: Uint8Array): readonly string[] {
  return createFigDocumentSession(bytes.slice().buffer).archiveRecordInfo().recordIds
}

/** An editor of a file whose second page is loading through a worker that has yet to answer. */
async function whileSecondPageLoads(firstId?: string) {
  await initCodec()
  const source = new SceneGraph()
  const second = source.addPage('Second')
  source.createNode('RECTANGLE', second.id, { ...(firstId && { id: firstId }), name: 'First' })
  source.createNode('RECTANGLE', second.id, { name: 'Last' })
  const bytes = await exportFigFile(source)
  const backend = openReaderSession(bytes.slice().buffer, 'first-page')
  const graph = deserializeSceneGraph(serializeSceneGraph(backend.graph))
  registerReaderRecovery(
    graph,
    bytes.slice().buffer,
    structuredClone(backend.checkpoint()),
    figRecordIds(bytes)
  )
  const worker = populationPort()
  registerFigPopulationWorker(graph, worker.worker, worker.port)
  const editor = createEditor({ graph, skipInitialGraphSetup: true })
  const pageId = graph.getPages()[1].id
  const switching = editor.switchPage(pageId)
  const result = structuredClone(backend.populate(pageId))
  const [firstLayer, ...otherLayers] = result.delta.created.map(([, node]) => node)
  const sendLayers = (created: SceneNode[]) =>
    worker.send({ type: 'population-chunk', requestId: asked.requestId, created })
  const asked = worker.request()
  return {
    editor,
    graph,
    pageId,
    switching,
    names: () => graph.getChildren(pageId).map((node) => node.name),
    sendFirstLayer: () => sendLayers([firstLayer]),
    sendOtherLayers: () => sendLayers(otherLayers),
    /** Ends the load, and one deleting the page waits for, naming no layers again, as the worker does. */
    sendResult: () => {
      const reply = (answered: Pick<typeof asked, 'requestId' | 'baseRevision'>) =>
        worker.send({
          type: 'population-result',
          requestId: answered.requestId,
          baseRevision: answered.baseRevision,
          ...result,
          delta: { ...result.delta, created: [] }
        })
      const latest = worker.request()
      reply(asked)
      if (latest.requestId !== asked.requestId) reply(latest)
    },
    close() {
      releaseFigPopulationWorker(graph)
      editor.dispose()
    }
  }
}

type Loading = Awaited<ReturnType<typeof whileSecondPageLoads>>

const deletions: Record<string, (loading: Loading) => unknown> = {
  'by hand': ({ editor, pageId }) => editor.deletePage(pageId),
  'by a script': ({ editor, graph, pageId }) =>
    editor.recordEdit({ label: 'Script' }, () => new FigmaAPI(graph).getNodeById(pageId)?.remove())
}

for (const [how, remove] of Object.entries(deletions)) {
  test(`a page deleted ${how} while it loads has its layers once undo brings it back`, async () => {
    const loading = await whileSecondPageLoads()
    const { editor, graph, pageId, names } = loading
    try {
      loading.sendFirstLayer()
      expect(names()).toEqual(['First'])
      const removed = remove(loading)
      loading.sendOtherLayers()
      loading.sendResult()
      await removed
      await loading.switching
      editor.undo.undo()
      await editor.switchPage(pageId)
      expect(names()).toEqual(['First', 'Last'])

      const saved = await parseFigFile(new Uint8Array(await exportFigFile(graph)).buffer)
      expect(saved.getChildren(saved.getPages()[1].id).map((node) => node.name)).toEqual([
        'First',
        'Last'
      ])
    } finally {
      loading.close()
    }
  })
}

test('a page removed by someone else while it loads is not counted as loaded', async () => {
  const loading = await whileSecondPageLoads()
  const { editor, graph, pageId, names } = loading
  try {
    graph.applyPeerChangesDuring(() => graph.deleteNode(pageId))
    loading.sendResult()
    await loading.switching
    graph.applyPeerChangesDuring(() =>
      graph.createNode('CANVAS', graph.rootId, { id: pageId, name: 'Second' })
    )
    await editor.switchPage(pageId)
    expect(names()).toEqual(['First', 'Last'])
  } finally {
    loading.close()
  }
})

// Figma's own files give records GUIDs such as `0:5`, spelled as ids the import mints.
for (const firstId of [undefined, '0:5']) {
  const layer = firstId ? `a layer whose record is ${firstId}` : 'a layer'
  test(`${layer} moved off a loading page stays where it went once the page is deleted`, async () => {
    const loading = await whileSecondPageLoads(firstId)
    const { editor, graph, pageId, names } = loading
    try {
      loading.sendFirstLayer()
      const [first] = graph.getPages()
      const moved = graph.getChildren(pageId)[0].id
      if (firstId) expect(moved).toBe(firstId)
      editor.recordEdit({ label: 'Move' }, () => graph.reparentNode(moved, first.id))
      const deleted = editor.deletePage(pageId)
      loading.sendOtherLayers()
      loading.sendResult()
      await deleted
      await loading.switching
      expect(graph.getNode(moved)?.parentId).toBe(first.id)

      editor.undo.undo()
      await editor.switchPage(pageId)
      expect(graph.getNode(moved)?.parentId).toBe(first.id)
      expect(names()).toEqual(['Last'])
      const saved = await parseFigFile(new Uint8Array(await exportFigFile(graph)).buffer)
      expect(
        saved.getPages().map((page) => saved.getChildren(page.id).map((node) => node.name))
      ).toEqual([['First'], ['Last']])
    } finally {
      loading.close()
    }
  })
}

test('layers regrouped as they move off a loading page all stay where they went', async () => {
  const loading = await whileSecondPageLoads()
  const { editor, graph, pageId } = loading
  try {
    loading.sendFirstLayer()
    loading.sendOtherLayers()
    const [first] = graph.getPages()
    const [inner, outer] = graph.getChildren(pageId).map((node) => node.id)
    editor.recordEdit({ label: 'Move' }, () => {
      graph.reparentNode(inner, outer)
      graph.reparentNode(outer, first.id)
    })
    const deleted = editor.deletePage(pageId)
    loading.sendResult()
    await deleted
    await loading.switching
    expect(graph.getNode(outer)?.parentId).toBe(first.id)
    expect(graph.getNode(inner)?.parentId).toBe(outer)

    editor.undo.undo()
    await editor.switchPage(pageId)
    expect(graph.getChildren(pageId)).toEqual([])
  } finally {
    loading.close()
  }
})

test('layers regrouped on a loading page keep their places once its deletion is undone', async () => {
  const loading = await whileSecondPageLoads()
  const { editor, graph, pageId } = loading
  try {
    loading.sendFirstLayer()
    loading.sendOtherLayers()
    const [inner, outer] = graph.getChildren(pageId).map((node) => node.id)
    editor.recordEdit({ label: 'Group' }, () => graph.reparentNode(inner, outer))
    const deleted = editor.deletePage(pageId)
    loading.sendResult()
    await deleted
    await loading.switching
    editor.undo.undo()
    await editor.switchPage(pageId)
    expect(graph.getNode(inner)?.parentId).toBe(outer)
  } finally {
    loading.close()
  }
})

// The worker names each new layer once, in the piece that brings it, so one that arrives while the
// page is gone comes again only if the page counts as not loaded.
for (const when of ['before', 'after']) {
  test(`a page someone else deletes and restores ${when} its first layers has them all`, async () => {
    const loading = await whileSecondPageLoads()
    const { editor, graph, pageId, names } = loading
    try {
      if (when === 'after') loading.sendFirstLayer()
      const layers = graph.getChildren(pageId).map((node) => structuredClone(node))
      graph.applyPeerChangesDuring(() => graph.deleteNode(pageId))
      if (when === 'before') loading.sendFirstLayer()
      graph.applyPeerChangesDuring(() => {
        graph.createNode('CANVAS', graph.rootId, { id: pageId, name: 'Second' })
        for (const layer of layers) graph.createNodeWithId(layer.id, layer.type, pageId, layer)
      })
      loading.sendOtherLayers()
      loading.sendResult()
      await loading.switching
      await editor.switchPage(pageId)
      expect(names()).toEqual(['First', 'Last'])
    } finally {
      loading.close()
    }
  })
}
