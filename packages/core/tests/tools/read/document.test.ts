import { describe, expect, test } from 'bun:test'

import { FigmaAPI } from '@open-pencil/core/figma-api'
import { SceneGraph } from '@open-pencil/scene-graph'

import { getDocumentInfo, type DocumentInfoResult } from '#core/tools/read/document'

describe('get_document_info', () => {
  test('counts layers by type and page, and lists the fonts in use', async () => {
    const graph = new SceneGraph()
    const [first] = graph.getPages()
    first.name = 'Cover'
    const second = graph.addPage('Screens')
    const third = graph.addPage('Screens')
    const frame = graph.createNode('FRAME', first.id, { name: 'Card' })
    graph.createNode('TEXT', frame.id, { name: 'Title', fontFamily: 'Inter' })
    graph.createNode('TEXT', second.id, { name: 'Body', fontFamily: 'Geist' })
    graph.createNode('RECTANGLE', third.id, { name: 'Box' })
    graph.createNode('RECTANGLE', third.id, { name: 'Box' })

    const result = (await getDocumentInfo.execute(new FigmaAPI(graph), {})) as DocumentInfoResult

    expect(result).toEqual({
      pages: [
        { id: first.id, name: 'Cover', nodes: 2 },
        { id: second.id, name: 'Screens', nodes: 1 },
        { id: third.id, name: 'Screens', nodes: 2 }
      ],
      totalNodes: 5,
      types: { FRAME: 1, TEXT: 2, RECTANGLE: 2 },
      fonts: ['Geist', 'Inter']
    })
  })

  test('lists only the families text layers and their style runs use', async () => {
    const graph = new SceneGraph()
    const [page] = graph.getPages()
    const frame = graph.createNode('FRAME', page.id, { name: 'Card' })
    graph.createNode('RECTANGLE', frame.id, { name: 'Box' })
    graph.createNode('TEXT', frame.id, {
      name: 'Title',
      text: 'Hello',
      fontFamily: 'Geist',
      styleRuns: [{ start: 0, length: 2, style: { fontFamily: 'Lora' } }]
    })

    const result = (await getDocumentInfo.execute(new FigmaAPI(graph), {})) as DocumentInfoResult

    expect(result.fonts).toEqual(['Geist', 'Lora'])
  })
})
