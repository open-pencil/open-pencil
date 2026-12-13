import { beforeAll, expect, test } from 'bun:test'

import { FigmaAPI, type FigmaInstanceNode } from '@open-pencil/core/figma-api'
import { exportFigFile, parseFigFile } from '@open-pencil/core/io/formats/fig'
import { parseFigBuffer, writeFigArchive } from '@open-pencil/fig'
import { symbolOverridesOf } from '@open-pencil/fig/instance-overrides'
import { initCodec, getCompiledSchema } from '@open-pencil/kiwi/fig/codec'
import { guidToString } from '@open-pencil/kiwi/fig/guid'
import { SceneGraph, type SceneNode } from '@open-pencil/scene-graph'
import {
  FIGURE_OVERRIDE,
  SPACING_OVERRIDE,
  setInstanceOverride
} from '@open-pencil/scene-graph/instances/overrides'
import { expectDefined } from '@open-pencil/test-support/assert'

beforeAll(async () => {
  await initCodec()
})
const tags = (node: SceneNode) =>
  node.fontFeatures
    .filter((x) => x.enabled && !['LIGA', 'CALT'].includes(x.tag))
    .map((x) => x.tag)
    .sort()
const features = (...tags: string[]) => tags.map((tag) => ({ tag, enabled: true }))

test('a hidden numeric label keeps equal local axes on first export and inherits unrelated features', async () => {
  let g = new SceneGraph()
  const page = g.getPages()[0].id,
    master = g.createNode('COMPONENT', page),
    badge = g.createNode('FRAME', master.id, { visible: false })
  const src = g.createNode('TEXT', badge.id, { text: '42', fontFeatures: features('LNUM', 'TNUM') })
  const owner = expectDefined(g.createInstance(master.id, page))
  const text = () => g.getChildren(g.getChildren(owner.id)[0].id)[0]
  for (const field of [FIGURE_OVERRIDE, SPACING_OVERRIDE])
    setInstanceOverride(owner.instanceOverrides, owner.id, text().id, field)
  for (let pass = 0; pass < 3; pass++) {
    if (pass === 1) {
      g.updateNode(src.id, { fontFeatures: features('ONUM', 'PNUM', 'ZERO') })
      g.syncInstances(master.id)
    }
    if (pass === 2) (new FigmaAPI(g).wrapNode(owner.id) as FigmaInstanceNode).resetOverrides()
    const bytes = await exportFigFile(g)
    const nodes = parseFigBuffer(bytes.slice().buffer).nodeChanges
    const claims = symbolOverridesOf(
      expectDefined(nodes.find((n) => n.guid && guidToString(n.guid) === owner.id))
    )
    const axis = claims.filter((c) => c.fontVariantNumericFigure || c.fontVariantNumericSpacing)
    if (pass === 2) expect(axis).toHaveLength(0)
    else {
      for (const c of axis) expect(c.guidPath?.guids?.map(guidToString)).toEqual([src.id])
      expect(
        axis.flatMap((c) => (c.fontVariantNumericFigure ? [c.fontVariantNumericFigure] : []))
      ).toEqual(['LINING'])
      expect(
        axis.flatMap((c) => (c.fontVariantNumericSpacing ? [c.fontVariantNumericSpacing] : []))
      ).toEqual(['TABULAR'])
    }
    g = await parseFigFile(bytes.slice().buffer)
    expect(tags(text())).toEqual(
      [
        ['LNUM', 'TNUM'],
        ['LNUM', 'TNUM', 'ZERO'],
        ['ONUM', 'PNUM', 'ZERO']
      ][pass]
    )
    expect(g.getChildren(owner.id)[0].visible).toBe(false)
  }
})
for (const [raw, local, inherited, merged, expected] of [
  [
    { fontVariantNumericFigure: 'OLDSTYLE' },
    ['ONUM', 'TNUM'],
    ['LNUM', 'PNUM', 'ZERO'],
    ['ONUM', 'PNUM', 'ZERO'],
    0
  ],
  [
    { fontVariantNumericSpacing: 'NORMAL' },
    ['LNUM'],
    ['ONUM', 'PNUM', 'ZERO'],
    ['ONUM', 'ZERO'],
    0
  ],
  [
    { fontVariantNumericFigure: 'LINING', fontVariantNumericSpacing: 'TABULAR' },
    ['LNUM', 'TNUM'],
    ['ONUM', 'PNUM', 'ZERO'],
    ['LNUM', 'TNUM', 'ZERO'],
    1
  ]
] satisfies [object, string[], string[], string[], number][]) {
  test(`only explicitly assigned numeric axes stay local: ${JSON.stringify(raw)}`, async () => {
    let graph = new SceneGraph()
    const page = graph.getPages()[0].id
    const master = graph.createNode('COMPONENT', page),
      source = graph.createNode('TEXT', master.id, {
        text: '100',
        fontFamily: 'Example',
        fontStyle: 'Book',
        fontWeight: 350,
        italic: true,
        derivedTextGlyphs: [
          { firstCharacter: 0, x: 0, y: 8, fontSize: 12, commandsBlob: Uint8Array.of(0) }
        ],
        fontFeatures: features('LNUM', 'TNUM')
      })
    const copy = expectDefined(graph.createInstance(master.id, page)),
      sibling = expectDefined(graph.createInstance(master.id, page))
    const archive = parseFigBuffer((await exportFigFile(graph)).slice().buffer)
    const { nodeChanges } = archive
    const item = (id: string) =>
      expectDefined(nodeChanges.find((x) => x.guid && guidToString(x.guid) === id))
    Object.assign(expectDefined(item(copy.id).symbolData), {
      symbolOverrides: [
        {
          guidPath: { guids: [item(source.id).guid] },
          // Repeating the face must preserve its saved weight and slant even after reshaping.
          ...('fontVariantNumericSpacing' in raw ? { fontName: item(source.id).fontName } : {}),
          ...raw
        }
      ]
    })
    const kiwiData = getCompiledSchema().encodeMessage({
      type: 'NODE_CHANGES',
      sessionID: 0,
      ackID: 0,
      nodeChanges,
      blobs: archive.blobs.map((bytes) => ({ bytes }))
    })
    const fixture = writeFigArchive({
      schemaDeflated: expectDefined(archive.figSchemaDeflated),
      kiwiData,
      thumbnailPNG: expectDefined(archive.thumbnailPNG),
      metaJSON: archive.metaJSON ?? '{}'
    })
    graph = await parseFigFile(fixture.slice().buffer)
    const child = (n: SceneNode) => graph.getChildren(n.id)[0]
    expect(child(copy)).toMatchObject({ fontStyle: 'Book', fontWeight: 350, italic: true })
    expect(tags(child(copy))).toEqual([...local])
    expect(tags(child(sibling))).toEqual(['LNUM', 'TNUM'])
    const before = structuredClone(child(copy).fontFeatures)
    expect(child(sibling).derivedTextGlyphs?.length ?? 0).toBe(1)
    expect(child(copy).derivedTextGlyphs?.length ?? 0).toBe(expected)
    graph.syncInstances(master.id)
    expect(child(copy).fontFeatures).toEqual(before)
    expect(child(copy).derivedTextGlyphs?.length ?? 0).toBe(expected)
    for (let pass = 0; pass < 3; pass++) {
      if (pass === 0) {
        graph.updateNode(source.id, { fontFeatures: features(...inherited) })
        graph.syncInstances(master.id)
      }
      const instance = new FigmaAPI(graph).wrapNode(copy.id) as FigmaInstanceNode
      if (pass === 1) instance.opacity = 0.4
      if (pass === 2) instance.resetOverrides()
      expect(tags(child(sibling))).toEqual(inherited)
      expect(tags(child(copy))).toEqual(pass === 2 ? inherited : merged)
      const bytes = await exportFigFile(graph)
      const records = parseFigBuffer(bytes.slice().buffer).nodeChanges
      const overrides = symbolOverridesOf(
        expectDefined(records.find((x) => x.guid && guidToString(x.guid) === copy.id))
      ).filter((x) => x.guidPath?.guids?.map(guidToString).join('/') === source.id)
      const numeric = Object.fromEntries(
        overrides.flatMap((x) => Object.entries(x).filter(([k]) => k.startsWith('fontVariant')))
      )
      expect(numeric).toEqual(pass === 2 ? {} : raw)
      graph = await parseFigFile(bytes.slice().buffer)
      expect(tags(child(copy))).toEqual(pass === 2 ? inherited : merged)
      expect(tags(child(sibling))).toEqual(inherited)
    }
  })
}
