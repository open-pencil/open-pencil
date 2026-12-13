import { beforeAll, describe, expect, test } from 'bun:test'

import { exportFigFile, parseFigFile } from '@open-pencil/core/io/formats/fig'
import { initCodec } from '@open-pencil/kiwi/fig/codec'
import { SceneGraph } from '@open-pencil/scene-graph'
import { isLottieModified, readLottie } from '@open-pencil/scene-graph/lottie'
import { layerImageHashes } from '@open-pencil/scene-graph/transfer'
import { expectDefined } from '@open-pencil/test-support/assert'

import { BUILTIN_IO_FORMATS, IORegistry } from '#core/io'
import { importLottie } from '#core/io/formats/lottie/import'

import { boxLayer, composition, fixed, PARENTING, SHAPES } from './cases'

beforeAll(() => initCodec())

function imported(file: unknown, source?: Parameters<typeof importLottie>[3]['source']) {
  const graph = new SceneGraph()
  const pageId = graph.getPages()[0].id
  const { nodeId } = importLottie(graph, pageId, file, { name: 'Imported', x: 0, y: 0, source })
  return { graph, frame: expectDefined(graph.getNode(nodeId)) }
}

describe('an imported Lottie frame', () => {
  test('is marked with its file and what the import left out', () => {
    const file = composition([{ ty: 5, ind: 1, nm: 'Title', ks: {}, ip: 0, op: 60, st: 0 }])
    const { graph, frame } = imported(file)
    const lottie = expectDefined(readLottie(frame))
    expect(lottie).toMatchObject({ format: 'json', frameRate: 60, leftOut: ['text'] })
    expect(JSON.parse(new TextDecoder().decode(graph.images.get(lottie.source)))).toEqual(file)
    // A copy into another document brings the file along.
    expect(layerImageHashes(frame)).toContain(lottie.source)
  })

  test('reads as unedited after moving, renaming, and a .fig round trip', async () => {
    // Lottie turns past half a turn, which a saved document keeps within it.
    const turned = composition([
      boxLayer(1, [0.2, 0.4, 0.9], { p: fixed([80, 60]), r: fixed(270) })
    ])
    for (const file of [turned, ...Object.values(PARENTING), ...Object.values(SHAPES)]) {
      const { graph, frame } = imported(file)
      graph.updateNode(frame.id, { x: 40, y: 20, name: 'Renamed' })
      expect(isLottieModified(graph, frame)).toBe(false)
      const reopened = await parseFigFile((await exportFigFile(graph)).slice().buffer)
      const copy = expectDefined(
        reopened.getChildren(reopened.getPages()[0].id).find((node) => readLottie(node))
      )
      expect(isLottieModified(reopened, copy)).toBe(false)
      expect(reopened.images.get(expectDefined(readLottie(copy)).source)).toBeDefined()
    }
  })

  test('reads as edited once a layer or a track changes', () => {
    const { graph, frame } = imported(PARENTING['a scaled parent'])
    const layer = expectDefined(graph.getChildren(frame.id)[0])
    graph.updateNode(layer.id, { opacity: 0.5 })
    expect(isLottieModified(graph, frame)).toBe(true)
    graph.updateNode(layer.id, { opacity: layer.opacity, keyframeTracks: {} })
    expect(isLottieModified(graph, frame)).toBe(true)
  })

  test('exports as the file it came from until it is edited', async () => {
    const bytes = new TextEncoder().encode(`${JSON.stringify(PARENTING['a scaled parent'])}\n`)
    const { graph, frame } = imported(PARENTING['a scaled parent'], { bytes, format: 'json' })
    const io = new IORegistry(BUILTIN_IO_FORMATS)
    const target = { scope: 'node', nodeId: frame.id } as const
    expect((await io.exportContent('lottie', { graph, target })).data).toBe(
      new TextDecoder().decode(bytes)
    )
    const layer = expectDefined(graph.getChildren(frame.id)[0])
    graph.updateNode(layer.id, { opacity: 0.5 })
    const rebuilt = await io.exportContent('lottie', { graph, target })
    expect(rebuilt.data).not.toBe(new TextDecoder().decode(bytes))
  })
})
