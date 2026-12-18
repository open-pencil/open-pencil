import { beforeAll, describe, expect, test } from 'bun:test'

import { unzipSync } from 'fflate'

import { exportFigFile, parseFigFile } from '@open-pencil/core/io/formats/fig'
import { initCodec } from '@open-pencil/kiwi/fig/codec'
import { SceneGraph } from '@open-pencil/scene-graph'
import { expectDefined } from '@open-pencil/test-support/assert'
import { storeImageBytes } from '@open-pencil/test-support/scene'
describe('fig export/import with images', () => {
  beforeAll(async () => {
    await initCodec()
  })

  test('exported zip contains images entries', async () => {
    const graph = new SceneGraph()
    const page = graph.getPages()[0]

    const bytes = new Uint8Array([0x89, 0x50, 0x4e, 0x47, 0x00, 0x01, 0x02, 0x03])
    const hash = storeImageBytes(graph, bytes)

    graph.createNode('RECTANGLE', page.id, {
      name: 'ImageNode',
      width: 100,
      height: 100,
      fills: [
        {
          type: 'IMAGE',
          color: { r: 0, g: 0, b: 0, a: 1 },
          opacity: 1,
          visible: true,
          imageHash: hash,
          imageScaleMode: 'FILL'
        }
      ]
    })

    const zip = await exportFigFile(graph)
    const entries = unzipSync(zip)

    expect(entries[`images/${hash}`]).toBeDefined()
    expect(new Uint8Array(entries[`images/${hash}`])).toEqual(bytes)
  })

  test('graph without images has no images entries', async () => {
    const graph = new SceneGraph()
    graph.createNode('RECTANGLE', graph.getPages()[0].id, {
      name: 'Plain',
      width: 50,
      height: 50
    })

    const zip = await exportFigFile(graph)
    const entries = unzipSync(zip)
    const imageKeys = Object.keys(entries).filter((k) => k.startsWith('images/'))

    expect(imageKeys).toHaveLength(0)
  })

  test('saving a change keeps unloaded pages and every original image', async () => {
    const graph = new SceneGraph()
    const first = graph.getPages()[0]
    const other = graph.addPage('Unvisited')
    const hash = storeImageBytes(graph, Uint8Array.of(1, 2, 3))
    const unused = storeImageBytes(graph, Uint8Array.of(4, 5, 6))
    graph.createNode('RECTANGLE', other.id, {
      name: 'Poster',
      fills: [
        {
          type: 'IMAGE',
          imageHash: hash,
          color: { r: 0, g: 0, b: 0, a: 1 },
          opacity: 1,
          visible: true
        }
      ]
    })
    const bytes = await exportFigFile(graph)
    const partial = await parseFigFile(bytes.slice().buffer, { populate: 'first-page' })
    const [cover, unvisited] = partial.getPages()
    expect(partial.getChildren(unvisited.id)).toHaveLength(0)
    partial.updateNode(cover.id, { name: first.name + ' edited' })
    const saved = await exportFigFile(partial, { withoutComments: true })
    const reopened = await parseFigFile(saved.slice().buffer)
    const pages = reopened.getPages()
    expect(pages[0].name).toBe(first.name + ' edited')
    expect(reopened.getChildren(pages[1].id)[0].fills[0].imageHash).toBe(hash)
    for (const key of [hash, unused])
      expect(reopened.images.get(key)).toEqual(graph.images.get(key))
  })

  test('round-trip preserves images', async () => {
    const graph = new SceneGraph()
    const page = graph.getPages()[0]

    const bytes1 = new Uint8Array([11, 22, 33, 44, 55])
    const bytes2 = new Uint8Array([66, 77, 88, 99])
    const hash1 = storeImageBytes(graph, bytes1)
    const hash2 = storeImageBytes(graph, bytes2)

    graph.createNode('RECTANGLE', page.id, {
      name: 'Img1',
      width: 100,
      height: 100,
      fills: [
        {
          type: 'IMAGE',
          color: { r: 0, g: 0, b: 0, a: 1 },
          opacity: 1,
          visible: true,
          imageHash: hash1,
          imageScaleMode: 'FILL'
        }
      ]
    })
    graph.createNode('ELLIPSE', page.id, {
      name: 'Img2',
      width: 80,
      height: 80,
      fills: [
        {
          type: 'IMAGE',
          color: { r: 0, g: 0, b: 0, a: 1 },
          opacity: 1,
          visible: true,
          imageHash: hash2,
          imageScaleMode: 'FIT'
        }
      ]
    })

    const zip = await exportFigFile(graph)
    const restored = await parseFigFile(zip.buffer as ArrayBuffer)

    expect(restored.images.size).toBe(2)
    expect(new Uint8Array(expectDefined(restored.images.get(hash1), 'restored image 1'))).toEqual(
      bytes1
    )
    expect(new Uint8Array(expectDefined(restored.images.get(hash2), 'restored image 2'))).toEqual(
      bytes2
    )

    const restoredImg1 = expectDefined(
      [...restored.getAllNodes()].find((node) => node.name === 'Img1'),
      'restored image node 1'
    )
    const restoredImg2 = expectDefined(
      [...restored.getAllNodes()].find((node) => node.name === 'Img2'),
      'restored image node 2'
    )
    expect(restoredImg1.fills[0].imageHash).toBe(hash1)
    expect(restoredImg2.fills[0].imageHash).toBe(hash2)
  })
})
