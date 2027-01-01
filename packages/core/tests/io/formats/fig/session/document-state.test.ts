import { expect, test } from 'bun:test'

import { failingPopulationWorker, populationPort } from '#core-tests/helpers/fig/population-worker'

import { createEditor } from '@open-pencil/core'
import { exportFigFile, populateFigPage } from '@open-pencil/core/io/formats/fig'
import { initCodec } from '@open-pencil/kiwi/fig/codec'
import { SceneGraph } from '@open-pencil/scene-graph'
import { expectDefined } from '@open-pencil/test-support/assert'
import { heldInstances } from '@open-pencil/test-support/heap'
import { HEAVY_TEST_TIMEOUT_MS } from '@open-pencil/test-support/heavy'

import { parseFigFileViaWorker } from '#core/io/formats/fig/read'
import { serializeSceneGraph, deserializeSceneGraph } from '#core/kiwi/fig/parse/transfer'
import {
  createPopulationWorkerClient,
  registerFigPopulationWorker,
  releaseFigPopulationWorker
} from '#core/kiwi/fig/population/client'
import { applyFigPopulationDelta } from '#core/kiwi/fig/population/delta'
import {
  registerReaderRecovery,
  releaseReaderRecovery,
  updateReaderRecovery,
  recoverReaderPage
} from '#core/kiwi/fig/session/document-state'
import { openReaderSession } from '#core/kiwi/fig/session/reader'

test('rejected worker response cannot mark an unloaded page loaded in recovery', async () => {
  await initCodec()
  const source = new SceneGraph()
  source.createNode('RECTANGLE', source.getPages()[0].id, { name: 'First' })
  source.createNode('RECTANGLE', source.addPage('Second').id, { name: 'Second node' })
  const bytes = await exportFigFile(source)
  const backend = openReaderSession(bytes.slice().buffer, 'first-page')
  const graph = deserializeSceneGraph(serializeSceneGraph(backend.graph))
  registerReaderRecovery(graph, bytes.slice().buffer, structuredClone(backend.checkpoint()))
  const worker = populationPort()
  const client = createPopulationWorkerClient(graph, worker.worker, worker.port)
  const pageId = graph.getPages()[1].id
  try {
    const pending = client.populate(pageId)
    const result = backend.populate(pageId)
    graph.updateNode(graph.rootId, { name: 'Edited locally' })
    worker.send({
      type: 'population-result',
      requestId: worker.request().requestId,
      baseRevision: worker.request().baseRevision + 1,
      ...structuredClone(result)
    })
    expect(await pending).toBeNull()
    expect(graph.getChildren(pageId)).toHaveLength(0)
    expect(recoverReaderPage(graph, pageId)).toBe(true)
    expect(graph.getChildren(pageId)[0].name).toBe('Second node')
    expect(graph.getNode(graph.rootId)?.name).toBe('Edited locally')
  } finally {
    client.terminate()
    releaseFigPopulationWorker(graph)
  }
})

test('page preparation recovers from a failed worker without replacing the edited graph', async () => {
  await initCodec()
  const source = new SceneGraph()
  source.createNode('RECTANGLE', source.getPages()[0].id, { name: 'First' })
  source.createNode('RECTANGLE', source.addPage('Second').id, { name: 'Second node' })
  source.createNode('RECTANGLE', source.addPage('Third').id, { name: 'Third node' })
  const bytes = await exportFigFile(source)
  const backend = openReaderSession(bytes.slice().buffer, 'first-page')
  const graph = deserializeSceneGraph(serializeSceneGraph(backend.graph))
  registerReaderRecovery(graph, bytes.slice().buffer, structuredClone(backend.checkpoint()))
  const secondResult = backend.populate(graph.getPages()[1].id)
  applyFigPopulationDelta(graph, structuredClone(secondResult.delta))
  if (!secondResult.checkpoint) throw new Error('Missing checkpoint')
  updateReaderRecovery(graph, structuredClone(secondResult.checkpoint))
  const secondNode = graph.getChildren(graph.getPages()[1].id)[0]
  registerFigPopulationWorker(graph, failingPopulationWorker())
  const editor = createEditor({ graph })
  const first = graph.getChildren(graph.getPages()[0].id)[0]
  graph.updateNode(first.id, { name: 'Edited' })
  try {
    await editor.preparePage(graph.getPages()[2].id)
    expect(graph.getChildren(graph.getPages()[1].id)).toEqual([secondNode])
    expect(graph.getChildren(graph.getPages()[2].id)[0].name).toBe('Third node')
    expect(editor.graph).toBe(graph)
    expect(graph.getNode(first.id)).toBe(first)
    expect(first.name).toBe('Edited')
    expect(graph.getChildren(graph.getPages()[1].id)[0].name).toBe('Second node')
  } finally {
    editor.dispose()
    releaseFigPopulationWorker(graph)
  }
  expect(() => recoverReaderPage(graph, graph.getPages()[2].id)).toThrow('No reader recovery state')
})

test('a page loaded on this thread stops the worker, so pages it loads later keep their own layers', async () => {
  await initCodec()
  const source = new SceneGraph()
  const component = source.createNode('COMPONENT', source.getPages()[0].id, { name: 'Card' })
  source.createNode('RECTANGLE', component.id, { name: 'Body' })
  source.createInstance(component.id, source.addPage('Second').id, { name: 'Second use' })
  source.createInstance(component.id, source.addPage('Third').id, { name: 'Third use' })
  const bytes = await exportFigFile(source)
  const backend = openReaderSession(bytes.slice().buffer, 'first-page')
  const graph = deserializeSceneGraph(serializeSceneGraph(backend.graph))
  registerReaderRecovery(graph, bytes.slice().buffer, structuredClone(backend.checkpoint()))
  const worker = populationPort()
  const post = worker.port.postMessage.bind(worker.port)
  worker.port.postMessage = (message) => {
    post(message)
    if (message.type !== 'populate') return
    const result = structuredClone(backend.populate(message.pageId))
    queueMicrotask(() =>
      worker.send({
        type: 'population-result',
        requestId: message.requestId,
        baseRevision: message.baseRevision,
        ...result
      })
    )
  }
  registerFigPopulationWorker(graph, worker.worker, worker.port)
  const editor = createEditor({ graph })
  const [, second, third] = graph.getPages()
  try {
    // As saving after a component edit, or a PDF export, loads a page the editor has not shown.
    expect(populateFigPage(graph, second.id)).toBe(true)
    await editor.preparePage(third.id)

    for (const page of [second, third]) {
      const [use] = graph.getChildren(page.id)
      const [body] = graph.getChildren(use.id)
      expect(body.name).toBe('Body')
      expect(body.parentId).toBe(use.id)
    }
    expect((await exportFigFile(graph)).byteLength).toBeGreaterThan(0)
  } finally {
    editor.dispose()
    releaseFigPopulationWorker(graph)
  }
})

test('a worker-opened document tells the layers its unloaded pages build from any other', async () => {
  await initCodec()
  const source = new SceneGraph()
  const first = source.createNode('RECTANGLE', source.getPages()[0].id, { name: 'First' })
  const second = source.addPage('Second')
  const later = source.createNode('RECTANGLE', second.id, { name: 'Later' })
  const component = source.createNode('COMPONENT', second.id, { name: 'Button' })
  const label = source.createNode('TEXT', component.id, { name: 'Label', text: 'Label' })
  const instance = expectDefined(
    source.createInstance(component.id, second.id, { name: 'Primary' }),
    'instance'
  )
  const bytes = await exportFigFile(source)
  const graph = await parseFigFileViaWorker(bytes.slice().buffer, { populate: 'first-page' })
  const editor = createEditor({ graph })
  try {
    const added = graph.createNode('RECTANGLE', graph.getPages()[0].id, { name: 'Added' })
    graph.deleteNode(added.id)
    expect(editor.isLayerPending(later.id)).toBe(true)
    expect(editor.isLayerPending(first.id)).toBe(false)
    expect(editor.isLayerPending(added.id)).toBe(false)
    // A copy inside an instance is the file's when the instance is.
    expect(editor.isLayerPending(`I${instance.id};${label.id}`)).toBe(true)
    expect(editor.isLayerPending(`I${added.id};${label.id}`)).toBe(false)

    await editor.loadPageNodes(graph.getPages()[1].id)
    expect(graph.getNode(later.id)?.name).toBe('Later')
    expect(editor.isLayerPending(later.id)).toBe(false)
    expect(graph.getNode(instance.id)?.childIds.length).toBe(1)
    expect(editor.isLayerPending(`I${instance.id};${label.id}`)).toBe(false)
  } finally {
    editor.dispose()
    releaseFigPopulationWorker(graph)
  }
}, 20000)

test(
  'a document kept after its reader is released does not hold the archive',
  async () => {
    await initCodec()
    class ReleasedArchive {
      readonly marker = true
    }
    const source = new SceneGraph()
    source.addPage('Second')
    const bytes = (await exportFigFile(source)).slice().buffer
    const checkpoint = openReaderSession(bytes, 'first-page').checkpoint()
    const graph = new SceneGraph()
    registerReaderRecovery(
      graph,
      Object.assign(bytes.slice(), { marker: new ReleasedArchive() }),
      checkpoint
    )
    releaseReaderRecovery(graph)

    expect([...heldInstances('SceneGraph', ['ReleasedArchive'])]).toEqual([])
    expect(graph.isNeededByUnloadedLayers('1:1')).toBe(false)
  },
  HEAVY_TEST_TIMEOUT_MS
)
