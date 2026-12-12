import { afterEach, describe, expect, test } from 'bun:test'

import { getTool, setupToolTest } from '#core-tests/helpers/tools'

import { isEmptyDocumentChange } from '@open-pencil/core'
import { FigmaAPI } from '@open-pencil/core/figma-api'
import { setWebPageImporter, type WebPageImportRequest } from '@open-pencil/core/tools'
import { SceneGraph } from '@open-pencil/scene-graph'
import { readWebPage, withWebPage } from '@open-pencil/scene-graph/web-page'

import { captureDocumentChange } from '#core/editor/history/document-change'

/** A page as the app's importer answers: its window frame, tagged, holding one text box. */
function importedPage({ url, viewport }: WebPageImportRequest): SceneGraph {
  const graph = new SceneGraph()
  const pageId = graph.getPages()[0].id
  const frame = graph.createNode('FRAME', pageId, {
    name: 'Example Domain',
    width: viewport.width,
    height: viewport.height + 300
  })
  frame.pluginData = withWebPage(frame, { url, viewport })
  graph.createNode('RECTANGLE', frame.id, { name: 'Hero', x: 40, y: 40, width: 200, height: 80 })
  return graph
}

function setup() {
  const { figma, graph } = setupToolTest()
  const asked: WebPageImportRequest[] = []
  setWebPageImporter({
    async import(request) {
      asked.push(request)
      return importedPage(request)
    }
  })
  return {
    figma,
    graph,
    asked,
    importPage: (args: Record<string, unknown>) =>
      getTool('import_web_page').execute(figma, args) as Promise<Record<string, unknown>>
  }
}

afterEach(() => setWebPageImporter(null))

describe('import_web_page tool', () => {
  test('places the page frame in the window asked for, keeping its address', async () => {
    const { figma, graph, asked, importPage } = setup()
    const parent = figma.createFrame()
    const result = await importPage({
      url: 'example.com/pricing',
      width: 390,
      height: 844,
      parent_id: parent.id,
      x: 10,
      y: 20
    })
    expect(asked).toEqual([
      {
        url: 'https://example.com/pricing',
        viewport: { width: 390, height: 844 },
        target: graph,
        signal: undefined
      }
    ])
    expect(result).toEqual({
      id: expect.any(String),
      name: 'Example Domain',
      url: 'https://example.com/pricing',
      width: 390,
      height: 1144
    })
    const frame = figma.getNodeById(String(result.id))
    expect(frame?.parent?.id).toBe(parent.id)
    expect([frame?.x, frame?.y]).toEqual([10, 20])
    expect(frame && 'children' in frame ? frame.children.map((child) => child.name) : []).toEqual([
      'Hero'
    ])
  })

  test('lays the page out in a laptop window and puts it beside what the page holds', async () => {
    const { figma, graph, asked, importPage } = setup()
    const existing = figma.createRectangle()
    existing.resize(300, 200)
    existing.x = 50
    existing.y = 60
    const result = await importPage({ url: 'https://example.com', name: 'Landing' })
    expect(asked[0]?.viewport).toEqual({ width: 1440, height: 900 })
    const frame = graph.getNode(String(result.id))
    expect(frame?.name).toBe('Landing')
    expect([frame?.x, frame?.y]).toEqual([450, 60])
    expect(frame && readWebPage(frame)).toEqual({
      url: 'https://example.com/',
      viewport: { width: 1440, height: 900 }
    })
  })

  test('records the placed layers as one change', async () => {
    const { figma, graph, importPage } = setup()
    const finish = captureDocumentChange(graph, figma.currentPage.id)
    await importPage({ url: 'example.com' })
    expect(isEmptyDocumentChange(finish())).toBe(false)
  })

  test('stops waiting for the page when the call is cancelled, and tells the importer', async () => {
    const graph = new SceneGraph()
    const controller = new AbortController()
    const figma = new FigmaAPI(graph, { signal: controller.signal })
    let seen: AbortSignal | undefined
    setWebPageImporter({
      import({ signal }) {
        seen = signal
        // A page that never finishes loading.
        return new Promise<SceneGraph>(() => {
          seen?.throwIfAborted()
        })
      }
    })
    const before = graph.nodes.size
    const call = Promise.resolve(getTool('import_web_page').execute(figma, { url: 'example.com' }))
    await Bun.sleep(0)
    controller.abort(new Error('Stopped'))

    await expect(call).rejects.toThrow('Stopped')
    expect(seen?.aborted).toBe(true)
    expect(graph.nodes.size).toBe(before)
  })

  test('passes on why a page could not be read, and changes nothing', async () => {
    const { graph, importPage } = setup()
    setWebPageImporter({
      async import() {
        throw new Error('The site refused the request.')
      }
    })
    const before = graph.nodes.size
    expect(await importPage({ url: 'example.com' })).toEqual({
      error: 'Could not import https://example.com/: The site refused the request.'
    })
    expect(graph.nodes.size).toBe(before)
  })

  test('reports a page that shows nothing', async () => {
    const { importPage } = setup()
    setWebPageImporter({ import: async () => new SceneGraph() })
    expect(await importPage({ url: 'example.com' })).toEqual({
      error: 'https://example.com/ showed nothing OpenPencil can import.'
    })
  })

  test('leaves an instance slot it was asked to fill alone when the page shows nothing', async () => {
    const { figma, graph, importPage } = setup()
    const component = figma.createComponent()
    const slot = figma.createFrame()
    component.appendChild(slot)
    slot.appendChild(figma.createRectangle())
    getTool('create_slot').execute(figma, { id: slot.id })
    const [slotCopy] = component.createInstance().children
    setWebPageImporter({ import: async () => new SceneGraph() })
    const finish = captureDocumentChange(graph, figma.currentPage.id)

    expect(await importPage({ url: 'example.com', parent_id: slotCopy.id })).toEqual({
      error: 'https://example.com/ showed nothing OpenPencil can import.'
    })
    expect(isEmptyDocumentChange(finish())).toBe(true)
  })

  test('refuses text that is no web address without loading anything', async () => {
    const { asked, importPage } = setup()
    expect(await importPage({ url: 'file:///etc/hosts' })).toEqual({
      error: '"file:///etc/hosts" is not a web address; pass one such as "https://example.com"'
    })
    expect(asked).toEqual([])
  })

  test('says where pages can be imported when nothing reads them', async () => {
    const { importPage } = setup()
    setWebPageImporter(null)
    expect(await importPage({ url: 'example.com' })).toEqual({
      error: expect.stringContaining('needs the OpenPencil app')
    })
  })
})
