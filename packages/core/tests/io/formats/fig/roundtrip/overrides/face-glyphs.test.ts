import { beforeAll, expect, test } from 'bun:test'

import { FigmaAPI, type FigmaInstanceNode } from '@open-pencil/core/figma-api'
import { exportFigFile, parseFigFile } from '@open-pencil/core/io/formats/fig'
import { parseFigBuffer } from '@open-pencil/fig'
import { derivedSymbolDataOf } from '@open-pencil/fig/instance-overrides'
import { initCodec } from '@open-pencil/kiwi/fig/codec'
import { guidToString } from '@open-pencil/kiwi/fig/guid'
import { SceneGraph } from '@open-pencil/scene-graph'
import { recordInstanceOverride } from '@open-pencil/scene-graph/instances'
import { expectDefined } from '@open-pencil/test-support/assert'

beforeAll(async () => {
  await initCodec()
})
test('a size claim cannot authorize glyphs for an unbound change of characters', async () => {
  const graph = new SceneGraph()
  const page = graph.getPages()[0].id
  const master = graph.createNode('COMPONENT', page)
  graph.createNode('TEXT', master.id, { text: '1', fontSize: 12 })
  const owner = expectDefined(graph.createInstance(master.id, page))
  const [copy] = graph.getChildren(owner.id)
  graph.updateNode(copy.id, { fontSize: 16, text: '2' })
  recordInstanceOverride(graph, copy.id, ['fontSize'])
  graph.updateNode(copy.id, {
    derivedTextGlyphs: [
      { firstCharacter: 0, x: 3, y: 8, fontSize: 16, commandsBlob: Uint8Array.of(0) }
    ]
  })
  const bytes = await exportFigFile(graph)
  const { nodeChanges } = parseFigBuffer(bytes.slice().buffer)
  const saved = expectDefined(nodeChanges.find((x) => x.guid && guidToString(x.guid) === owner.id))
  expect(derivedSymbolDataOf(saved).filter((entry) => entry.derivedTextData)).toHaveLength(0)
  const reopened = await parseFigFile(bytes.slice().buffer)
  const [label] = reopened.getChildren(owner.id)
  expect(label.text).toBe('1')
  expect(label.derivedTextGlyphs?.length ?? 0).toBe(0)
})

for (const key of ['fontFamily', 'fontSize'] as const) {
  test(`a ${key} override owns its glyphs even with the same characters`, async () => {
    let graph = new SceneGraph()
    const master = graph.createNode('COMPONENT', graph.getPages()[0].id),
      box = graph.createNode('FRAME', master.id, { visible: false })
    const glyph = (x: number, fontSize: number) => [
      { firstCharacter: 0, x, y: 8, fontSize, commandsBlob: Uint8Array.of(0) }
    ]
    const src = graph.createNode('TEXT', box.id, {
      text: '1',
      fontFamily: 'First',
      fontSize: 12,
      derivedTextGlyphs: glyph(1, 12)
    })
    const [owner, sibling] = [0, 1].map(() =>
      expectDefined(graph.createInstance(master.id, graph.getPages()[0].id))
    )
    const label = (id: string) => graph.getChildren(graph.getChildren(id)[0].id)[0]
    const copy = label(owner.id),
      face = key === 'fontFamily' ? { fontFamily: 'Second' } : { fontSize: 16 }
    graph.updateNode(copy.id, face)
    recordInstanceOverride(graph, copy.id, [key])
    graph.updateNode(copy.id, { derivedTextGlyphs: glyph(3, copy.fontSize) })
    for (let pass = 0; pass < 3; pass++) {
      const instance = new FigmaAPI(graph).wrapNode(owner.id) as FigmaInstanceNode
      if (pass === 1) instance.opacity = 0.5
      if (pass === 2) instance.resetOverrides()
      const bytes = await exportFigFile(graph),
        { nodeChanges } = parseFigBuffer(bytes.slice().buffer)
      const saved = (id: string) =>
        derivedSymbolDataOf(
          expectDefined(nodeChanges.find((x) => x.guid && guidToString(x.guid) === id))
        ).filter((c) => c.derivedTextData)
      expect(saved(sibling.id)).toHaveLength(0)
      const runs = saved(owner.id)
      expect(runs).toHaveLength(pass === 2 ? 0 : 1)
      if (pass !== 2) expect(runs[0].guidPath?.guids?.map(guidToString)).toEqual([src.id])
      graph = await parseFigFile(bytes.slice().buffer)
      expect(label(owner.id).text).toBe('1')
      expect(label(owner.id)[key]).toBe(pass === 2 ? src[key] : copy[key])
      expect(label(owner.id).derivedTextGlyphs?.[0]?.x).toBe(pass === 2 ? 1 : 3)
      expect(label(sibling.id).derivedTextGlyphs?.[0]?.x).toBe(1)
    }
  })
}
