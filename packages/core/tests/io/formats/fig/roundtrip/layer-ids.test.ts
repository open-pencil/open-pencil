import { beforeAll, describe, expect, test } from 'bun:test'

import { exportFigFile, parseFigFile } from '@open-pencil/core/io/formats/fig'
import { parseFigBuffer } from '@open-pencil/fig'
import { initCodec } from '@open-pencil/kiwi/fig/codec'
import { guidToString } from '@open-pencil/kiwi/fig/guid'
import { SceneGraph } from '@open-pencil/scene-graph'

async function reopen(graph: SceneGraph): Promise<SceneGraph> {
  return parseFigFile((await exportFigFile(graph)).slice().buffer)
}

function layerIds(graph: SceneGraph): string[] {
  return [...graph.getAllNodes()].map((node) => node.id).toSorted()
}

/** The GUID a save gives the layer named `name`. */
function savedGuidOf(bytes: Uint8Array, name: string): string | undefined {
  const nodeChange = parseFigBuffer(new Uint8Array(bytes).buffer).nodeChanges.find(
    (change) => change.name === name
  )
  return nodeChange?.guid ? guidToString(nodeChange.guid) : undefined
}

describe('.fig layer ids', () => {
  beforeAll(async () => {
    await initCodec()
  })

  test('a layer keeps its id through a save and a reopen, as do layers added after opening', async () => {
    const source = new SceneGraph()
    const page = source.getPages()[0].id
    const frame = source.createNode('FRAME', page, { name: 'Card', width: 200, height: 100 })
    source.createNode('RECTANGLE', frame.id, { name: 'Background', width: 200, height: 100 })
    source.addPage('Second')

    const opened = await reopen(source)
    const added = opened.createNode('ELLIPSE', opened.getPages()[0].id, { name: 'Added' })
    const before = layerIds(opened)
    const reopened = await reopen(opened)

    expect(layerIds(reopened)).toEqual(before)
    expect(reopened.getNode(added.id)?.name).toBe('Added')
    expect(opened.rootId).toBe(source.rootId)
    expect(reopened.rootId).toBe(source.rootId)
  })

  test('every open of the same file gives every layer the same id, inside instances too', async () => {
    const source = new SceneGraph()
    const page = source.getPages()[0].id
    const component = source.createNode('COMPONENT', page, {
      name: 'Button',
      width: 80,
      height: 32
    })
    source.createNode('TEXT', component.id, { name: 'Label', text: 'Go' })
    source.createInstance(component.id, page)
    const bytes = await exportFigFile(source)

    const first = await parseFigFile(bytes.slice().buffer)
    const second = await parseFigFile(bytes.slice().buffer)

    expect(layerIds(second)).toEqual(layerIds(first))
  })

  test('keeps saved GUIDs of reopened nodes when a sibling is inserted before them', async () => {
    const graph = new SceneGraph()
    graph.createNode('FRAME', graph.getPages()[0].id, { name: 'Card' })
    const saved = await exportFigFile(graph)

    const reopened = await parseFigFile(saved.slice().buffer)
    const page = reopened.getPages()[0]
    const inserted = reopened.createNode('RECTANGLE', page.id, { name: 'Inserted' })
    reopened.insertChildAt(inserted.id, page.id, 0)
    const resaved = await exportFigFile(reopened)

    const cardGuid = savedGuidOf(saved, 'Card')
    expect(cardGuid).toBeDefined()
    expect(savedGuidOf(resaved, 'Card')).toBe(cardGuid)
    const insertedGuid = savedGuidOf(resaved, 'Inserted')
    expect(insertedGuid).toBeDefined()
    expect(insertedGuid).not.toBe(cardGuid)
  })

  test('keeps the GUIDs of new layers across saves when a sibling is inserted before them', async () => {
    const graph = new SceneGraph()
    const page = graph.getPages()[0]
    graph.createNode('FRAME', page.id, { name: 'Card' })
    const cardGuid = savedGuidOf(await exportFigFile(graph), 'Card')

    const inserted = graph.createNode('RECTANGLE', page.id, { name: 'Inserted' })
    graph.insertChildAt(inserted.id, page.id, 0)
    const resaved = await exportFigFile(graph)

    expect(cardGuid).toBeDefined()
    expect(savedGuidOf(resaved, 'Card')).toBe(cardGuid)
    const insertedGuid = savedGuidOf(resaved, 'Inserted')
    expect(insertedGuid).toBeDefined()
    expect(insertedGuid).not.toBe(cardGuid)
  })

  test('gives an opened layer its saved GUID when a new layer has the same ID', async () => {
    let next = 0
    const graph = new SceneGraph(() => `9:${++next}`)
    const page = graph.getPages()[0]
    const created = graph.createNode('FRAME', page.id, { name: 'Created' })
    const opened = graph.createNode('FRAME', page.id, { name: 'Opened' })
    graph.updateNode(opened.id, { source: { ...opened.source, id: created.id } })
    const saved = await exportFigFile(graph)

    expect(savedGuidOf(saved, 'Opened')).toBe(created.id)
    expect(savedGuidOf(saved, 'Created')).toBeDefined()
    expect(savedGuidOf(saved, 'Created')).not.toBe(created.id)
  })
})
