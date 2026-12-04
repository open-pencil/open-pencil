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
    const frame = graph.createNode('FRAME', first.id, { name: 'Card' })
    graph.createNode('TEXT', frame.id, { name: 'Title', fontFamily: 'Inter' })
    graph.createNode('TEXT', second.id, { name: 'Body', fontFamily: 'Geist' })

    const result = (await getDocumentInfo.execute(new FigmaAPI(graph), {})) as DocumentInfoResult

    expect(result).toEqual({
      pages: 2,
      totalNodes: 3,
      types: { FRAME: 1, TEXT: 2 },
      fonts: ['Geist', 'Inter'],
      pageCounts: { Cover: 2, Screens: 1 }
    })
  })
})
