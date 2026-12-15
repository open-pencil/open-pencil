import { afterEach, describe, expect, setDefaultTimeout, setSystemTime, test } from 'bun:test'

import { exportFigFile, parseFigFile } from '@open-pencil/core/io/formats/fig'
import { SceneGraph } from '@open-pencil/scene-graph'

setDefaultTimeout(60_000)

function sampleDocument() {
  const graph = new SceneGraph()
  const page = graph.getPages()[0]
  graph.createNode('RECTANGLE', page.id, { name: 'Card', x: 49, y: 3, width: 345, height: 308 })
  graph.createNode('ELLIPSE', page.id, { name: 'Dot', x: 10, y: 20, width: 30, height: 30 })
  return graph
}

afterEach(() => {
  setSystemTime()
})

describe('.fig export bytes', () => {
  test('the same document saved at different times writes the same bytes', async () => {
    const graph = sampleDocument()

    setSystemTime(new Date('2026-01-05T08:00:00Z'))
    const first = await exportFigFile(graph, { documentName: 'Doc' })
    setSystemTime(new Date('2026-07-19T17:31:43Z'))
    const second = await exportFigFile(graph, { documentName: 'Doc' })

    expect(second).toEqual(first)
  })

  test('an opened document saved under a new name at different times writes the same bytes', async () => {
    const bytes = await exportFigFile(sampleDocument(), { documentName: 'Doc' })
    const reopened = await parseFigFile(bytes.slice().buffer, { populate: 'all' })

    setSystemTime(new Date('2026-01-05T08:00:00Z'))
    const first = await exportFigFile(reopened, { documentName: 'Renamed' })
    setSystemTime(new Date('2026-07-19T17:31:43Z'))
    const second = await exportFigFile(reopened, { documentName: 'Renamed' })

    expect(second).toEqual(first)
    const renamed = await parseFigFile(second.slice().buffer, { populate: 'all' })
    const page = renamed.getPages()[0]
    expect(renamed.getChildren(page.id).map((node) => node.name)).toEqual(['Card', 'Dot'])
  })

  test('an opened document with a changed layer saved at different times writes the same bytes', async () => {
    const bytes = await exportFigFile(sampleDocument(), { documentName: 'Doc' })
    const reopened = await parseFigFile(bytes.slice().buffer, { populate: 'all' })
    const page = reopened.getPages()[0]
    const card = reopened.getChildren(page.id).find((node) => node.name === 'Card')
    if (!card) throw new Error('Missing Card')
    reopened.updateNode(card.id, { x: 120 })

    setSystemTime(new Date('2026-01-05T08:00:00Z'))
    const first = await exportFigFile(reopened, { documentName: 'Doc' })
    setSystemTime(new Date('2026-07-19T17:31:43Z'))
    const second = await exportFigFile(reopened, { documentName: 'Doc' })

    expect(second).toEqual(first)
    expect(second).not.toEqual(bytes)
  })
})
