import { expect, test } from 'bun:test'

import { populationPort } from '#core-tests/helpers/fig/population-worker'

import { createEditor } from '@open-pencil/core'
import { FigmaAPI } from '@open-pencil/core/figma-api'
import { exportFigFile, parseFigFile } from '@open-pencil/core/io/formats/fig'
import { initCodec } from '@open-pencil/kiwi/fig/codec'
import { SceneGraph } from '@open-pencil/scene-graph'

import { deserializeSceneGraph, serializeSceneGraph } from '#core/kiwi/fig/parse/transfer'
import {
  registerFigPopulationWorker,
  releaseFigPopulationWorker
} from '#core/kiwi/fig/population/client'
import { registerReaderRecovery } from '#core/kiwi/fig/session/document-state'
import { openReaderSession } from '#core/kiwi/fig/session/reader'

/** An editor of a file whose second page is loading through a worker that has yet to answer. */
async function whileSecondPageLoads() {
  await initCodec()
  const source = new SceneGraph()
  const second = source.addPage('Second')
  source.createNode('RECTANGLE', second.id, { name: 'First' })
  source.createNode('RECTANGLE', second.id, { name: 'Last' })
  const bytes = await exportFigFile(source)
  const backend = openReaderSession(bytes.slice().buffer, 'first-page')
  const graph = deserializeSceneGraph(serializeSceneGraph(backend.graph))
  registerReaderRecovery(graph, bytes.slice().buffer, structuredClone(backend.checkpoint()))
  const worker = populationPort()
  registerFigPopulationWorker(graph, worker.worker, worker.port)
  const editor = createEditor({ graph, skipInitialGraphSetup: true })
  const pageId = graph.getPages()[1].id
  const switching = editor.switchPage(pageId)
  const result = structuredClone(backend.populate(pageId))
  const { requestId, baseRevision } = worker.request()
  return {
    editor,
    graph,
    pageId,
    switching,
    names: () => graph.getChildren(pageId).map((node) => node.name),
    sendFirstLayer: () =>
      worker.send({
        type: 'population-chunk',
        requestId,
        created: result.delta.created.slice(0, 1).map(([, node]) => node)
      }),
    sendResult: () =>
      worker.send({ type: 'population-result', requestId, baseRevision, ...result }),
    close() {
      releaseFigPopulationWorker(graph)
      editor.dispose()
    }
  }
}

type Loading = Awaited<ReturnType<typeof whileSecondPageLoads>>

const deletions: Record<string, (loading: Loading) => void> = {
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
      remove(loading)
      loading.sendResult()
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
