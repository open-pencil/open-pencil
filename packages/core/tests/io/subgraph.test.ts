import { describe, expect, test } from 'bun:test'

import { extractExportGraph } from '@open-pencil/core/io'
import { exportFigFile, parseFigFile } from '@open-pencil/core/io/formats/fig'
import { parseFigBuffer } from '@open-pencil/fig'
import type { SymbolData } from '@open-pencil/fig/instance-overrides'
import { initCodec } from '@open-pencil/kiwi/fig/codec'
import { guidToString } from '@open-pencil/kiwi/fig/guid'
import { SceneGraph } from '@open-pencil/scene-graph'
import { expectDefined } from '@open-pencil/test-support/assert'
import { sharedGoldPreviewFixture } from '@open-pencil/test-support/fig/fixtures'

import { extractPageContext, pageContextCopies } from '#core/io/subgraph'
import { computeAllLayouts } from '#core/layout'

/** A Switch set with two variants, and a card on the same page holding an Off instance. */
function cardWithSwitch() {
  const graph = new SceneGraph()
  const pageId = graph.getPages()[0].id
  const set = graph.createNode('COMPONENT_SET', pageId, { name: 'Switch' })
  const off = graph.createNode('COMPONENT', set.id, { name: 'State=Off' })
  const on = graph.createNode('COMPONENT', set.id, { name: 'State=On' })
  const card = graph.createNode('FRAME', pageId, { name: 'Card' })
  const instance = graph.createInstance(off.id, card.id)
  if (!instance) throw new Error('No instance')
  return { graph, pageId, card, instance, off, on }
}

describe('extracting page context', () => {
  test("brings an instance's main component, or its whole set when asked", () => {
    const { graph, pageId, card, off, on } = cardWithSwitch()
    const plain = extractPageContext(graph, pageId, [card.id])
    expect(plain.getNode(off.id)).toBeDefined()
    expect(plain.getNode(on.id)).toBeUndefined()
    const withSets = extractPageContext(graph, pageId, [card.id], { componentSets: true })
    expect(withSets.getNode(on.id)).toBeDefined()
  })

  test('indexes instances by component, so the copy can sync and swap them', () => {
    const { graph, pageId, card, instance, off } = cardWithSwitch()
    const copy = extractPageContext(graph, pageId, [card.id], { componentSets: true })
    expect([...(copy.instanceIndex.get(off.id) ?? [])]).toEqual([instance.id])
  })

  test('shares the main components it never changes, and gives each copy layers of its own', () => {
    const { graph, pageId, card, instance, off, on } = cardWithSwitch()
    const copy = pageContextCopies(graph, pageId, [card.id], {
      componentSets: true,
      shareComponents: true
    })
    const [first, second] = [copy(), copy()]
    expect(first.getNode(on.id)).toBe(expectDefined(graph.getNode(on.id), 'component'))
    expect(first.getNode(card.id)).not.toBe(graph.getNode(card.id))
    expect(first.getNode(card.id)).not.toBe(second.getNode(card.id))

    first.updateNode(card.id, { name: 'Renamed' })
    first.swapInstanceComponent(instance.id, on.id)
    expect(graph.getNode(card.id)?.name).toBe('Card')
    expect(second.getNode(card.id)?.name).toBe('Card')
    expect(graph.getNode(instance.id)?.componentId).toBe(off.id)
  })

  test('lays out and switches layers without writing into the values they share', () => {
    const { graph, pageId, card, instance, on } = cardWithSwitch()
    graph.updateNode(card.id, { layoutMode: 'HORIZONTAL', itemSpacing: 4 })
    graph.updateNode(on.id, { width: 60 })
    graph.updateNode(instance.id, { opacity: 0.5 })
    const before = structuredClone([...graph.nodes])
    const copy = extractPageContext(graph, pageId, [card.id], {
      componentSets: true,
      shareComponents: true
    })
    copy.swapInstanceComponent(instance.id, on.id)
    computeAllLayouts(copy, card.id)
    copy.updateNode(instance.id, { name: 'Renamed' })
    expect(copy.getNode(instance.id)?.componentId).toBe(on.id)
    expect([...graph.nodes]).toEqual(before)
  })

  test('copies what holds the layers, which laying them out again writes to', () => {
    const { graph, pageId, card, instance } = cardWithSwitch()
    const copy = extractPageContext(graph, pageId, [instance.id], { shareComponents: true })
    copy.updateNode(card.id, { width: 1234 })
    expect(graph.getNode(card.id)?.width).not.toBe(1234)
  })

  test("copies the source's tables, or shares them for a read-only view", () => {
    const { graph, pageId, card } = cardWithSwitch()
    expect(extractPageContext(graph, pageId, [card.id]).variables).not.toBe(graph.variables)
    const shared = extractPageContext(graph, pageId, [card.id], { shareTables: true })
    expect(shared.variables).toBe(graph.variables)
    expect(shared.images).toBe(graph.images)
  })
})

describe('export subgraph extraction', () => {
  test('a selection drawn and dropped shares the layers it keeps as they are', () => {
    const { graph, pageId, card, instance, off } = cardWithSwitch()
    const label = graph.createNode('TEXT', card.id, { name: 'Label' })
    const shared = extractExportGraph(
      graph,
      { scope: 'selection', nodeIds: [card.id] },
      { shareNodes: true }
    ).graph
    // Layers kept whole are the source's own, components the card uses among them.
    expect(shared.getNode(label.id)).toBe(expectDefined(graph.getNode(label.id)))
    expect(shared.getNode(instance.id)).toBe(expectDefined(graph.getNode(instance.id)))
    expect(shared.getNode(off.id)).toBeDefined()
    // The selection and the trimmed page are copies, so placing them leaves the source alone.
    const ownCard = expectDefined(shared.getNode(card.id))
    expect(ownCard).not.toBe(graph.getNode(card.id))
    ownCard.x = 500
    expectDefined(shared.getNode(pageId)).childIds = []
    expect(graph.getNode(card.id)?.x).toBe(0)
    expect(graph.getChildren(pageId).map((node) => node.id)).toContain(card.id)

    // Without the option, every layer is a copy.
    const copied = extractExportGraph(graph, { scope: 'selection', nodeIds: [card.id] }).graph
    expect(copied.getNode(label.id)).not.toBe(graph.getNode(label.id))
    expect(copied.getNode(label.id)).toEqual(graph.getNode(label.id))
  })

  test('page extraction keeps the source root and page descendants', () => {
    const graph = new SceneGraph()
    const page = graph.getPages()[0]
    const frame = graph.createNode('FRAME', page.id, {
      name: 'Frame',
      x: 10,
      y: 20,
      width: 100,
      height: 100
    })
    const text = graph.createNode('TEXT', frame.id, {
      name: 'Label',
      text: 'Hello',
      width: 50,
      height: 20
    })

    const extracted = extractExportGraph(graph, { scope: 'page', pageId: page.id })
    const extractedPages = extracted.graph.getPages(true)

    expect(extracted.graph.rootId).toBe(graph.rootId)
    expect(extractedPages.map((node) => node.id)).toEqual([page.id])
    expect(extracted.graph.getNode(page.id)?.childIds).toEqual([frame.id])
    expect(extracted.graph.getNode(frame.id)?.childIds).toEqual([text.id])
    expect(extracted.graph.getNode(text.id)?.text).toBe('Hello')
  })

  test('page extraction includes component dependencies for instances', () => {
    const graph = new SceneGraph()
    const page = graph.getPages()[0]
    const libraryPage = graph.addPage('Library')
    const component = graph.createNode('COMPONENT', libraryPage.id, {
      name: 'Button',
      width: 100,
      height: 40
    })
    graph.createNode('TEXT', component.id, {
      name: 'Label',
      text: 'Button',
      width: 80,
      height: 20
    })
    const instance = expectDefined(graph.createInstance(component.id, page.id), 'instance')

    const extracted = extractExportGraph(graph, { scope: 'page', pageId: page.id })

    expect(extracted.graph.getNode(instance.id)?.type).toBe('INSTANCE')
    expect(extracted.graph.getNode(component.id)?.type).toBe('COMPONENT')
    expect(extracted.graph.getNode(libraryPage.id)?.type).toBe('CANVAS')
  })

  test('selection export carries the images strokes and video fills draw', () => {
    const graph = new SceneGraph()
    const black = { r: 0, g: 0, b: 0, a: 1 }
    graph.images.set('stroke-image', new Uint8Array([1]))
    graph.images.set('video-poster', new Uint8Array([2]))
    graph.images.set('unused', new Uint8Array([3]))
    const layer = graph.createNode('RECTANGLE', graph.getPages()[0].id, {
      fills: [
        { type: 'VIDEO', color: black, opacity: 1, visible: true, imageHash: 'video-poster' }
      ],
      strokes: [
        {
          type: 'IMAGE',
          color: black,
          opacity: 1,
          visible: true,
          imageHash: 'stroke-image',
          weight: 2,
          align: 'INSIDE'
        }
      ]
    })

    const extracted = extractExportGraph(graph, { scope: 'selection', nodeIds: [layer.id] })

    expect([...extracted.graph.images.keys()].sort()).toEqual(['stroke-image', 'video-poster'])
  })

  test('selection export carries the poster only a vector region draws', () => {
    const graph = new SceneGraph()
    graph.images.set('region-poster', new Uint8Array([1]))
    const vector = graph.createNode('VECTOR', graph.getPages()[0].id, {
      fills: [],
      vectorNetwork: {
        vertices: [],
        segments: [],
        regions: [
          {
            windingRule: 'NONZERO',
            loops: [],
            fills: [
              {
                type: 'VIDEO',
                color: { r: 0, g: 0, b: 0, a: 1 },
                opacity: 1,
                visible: true,
                imageHash: 'region-poster',
                videoHash: 'a'.repeat(40)
              }
            ]
          }
        ]
      }
    })

    const extracted = extractExportGraph(graph, { scope: 'selection', nodeIds: [vector.id] })

    expect([...extracted.graph.images.keys()]).toEqual(['region-poster'])
  })

  test('fig page export preserves valid instance component references without serializing instance children', async () => {
    await initCodec()
    const graph = new SceneGraph()
    const page = graph.getPages()[0]
    const libraryPage = graph.addPage('Library')
    const component = graph.createNode('COMPONENT', libraryPage.id, {
      name: 'Button',
      width: 100,
      height: 40
    })
    const instance = graph.createInstance(component.id, page.id)
    if (!instance) throw new Error('Expected instance')

    const extracted = extractExportGraph(graph, { scope: 'page', pageId: page.id })
    const exported = await exportFigFile(extracted.graph)
    const parsed = await parseFigFile(exported.buffer as ArrayBuffer)
    const parsedInstance = [...parsed.getAllNodes()].find(
      (node) => node.type === 'INSTANCE' && node.name === instance.name
    )

    expect(parsedInstance?.type).toBe('INSTANCE')
    expect(parsedInstance?.componentId).toBeTruthy()
    expect(parsed.getNode(parsedInstance?.componentId ?? '')?.type).toBe('COMPONENT')

    const exportedAgain = await exportFigFile(extracted.graph)
    const reparsed = await parseFigFile(exportedAgain.buffer as ArrayBuffer)
    const reparsedInstance = [...reparsed.getAllNodes()].find(
      (node) => node.type === 'INSTANCE' && node.name === instance.name
    )
    expect(reparsedInstance?.childIds).toEqual([])
  })

  test('fig export preserves imported instance symbol overrides and guids', async () => {
    await initCodec()
    // exportFigFile clones its source, so the shared read-only parse is safe.
    const { graph } = await sharedGoldPreviewFixture()
    const exported = await exportFigFile(graph)
    const parsed = parseFigBuffer(exported.buffer as ArrayBuffer)
    const input = parsed.nodeChanges.find(
      (node) => node.guid && guidToString(node.guid) === '1:3503'
    )
    const lists = parsed.nodeChanges.find(
      (node) => node.guid && guidToString(node.guid) === '1:3491'
    )

    const inputSymbolData = input?.symbolData as SymbolData | undefined
    const listsSymbolData = lists?.symbolData as SymbolData | undefined

    expect(input?.type).toBe('INSTANCE')
    expect(inputSymbolData?.symbolOverrides?.length).toBe(9)
    expect(inputSymbolData?.uniformScaleFactor).toBeCloseTo(0.8908441662788391)
    expect(listsSymbolData?.symbolOverrides?.length).toBe(5)
  }, 15000)
})

describe('extracting an export', () => {
  test('brings the layer a pattern paint tiles, from any page', () => {
    const graph = new SceneGraph()
    const pageId = graph.getPages()[0].id
    const sources = graph.addPage('Sources')
    const holder = graph.createNode('FRAME', sources.id)
    const source = graph.createNode('FRAME', holder.id)
    const stripe = graph.createNode('LINE', source.id)
    const target = graph.createNode('RECTANGLE', pageId, {
      fills: [
        {
          type: 'PATTERN',
          color: { r: 0, g: 0, b: 0, a: 1 },
          opacity: 1,
          visible: true,
          sourceNodeId: source.id
        }
      ]
    })
    const copy = extractExportGraph(graph, { scope: 'selection', nodeIds: [target.id] }).graph
    expect(copy.getNode(stripe.id)).toBeDefined()
    expect(copy.getNode(holder.id)).toBeDefined()
    expect(copy.getNode(sources.id)?.childIds).toEqual([holder.id])
  })

  test('brings every layer of a source that another source sits inside', () => {
    for (const innerFirst of [true, false]) {
      const graph = new SceneGraph()
      const pageId = graph.getPages()[0].id
      const outer = graph.createNode('FRAME', pageId, { x: 200 })
      const inner = graph.createNode('FRAME', outer.id)
      const innerMark = graph.createNode('LINE', inner.id)
      const outerMark = graph.createNode('LINE', outer.id)
      const pattern = (sourceNodeId: string) => ({
        type: 'PATTERN' as const,
        color: { r: 0, g: 0, b: 0, a: 1 },
        opacity: 1,
        visible: true,
        sourceNodeId
      })
      const order = innerFirst ? [inner, outer] : [outer, inner]
      const targets = order.map((source) =>
        graph.createNode('RECTANGLE', pageId, { fills: [pattern(source.id)] })
      )
      const nodeIds = targets.map((target) => target.id)
      const copy = extractExportGraph(graph, { scope: 'selection', nodeIds }).graph
      expect(copy.getNode(innerMark.id)).toBeDefined()
      expect(copy.getNode(outerMark.id)).toBeDefined()
    }
  })

  test("brings the layer a vector region's pattern fill tiles", () => {
    const graph = new SceneGraph()
    const pageId = graph.getPages()[0].id
    const sources = graph.addPage('Sources')
    const source = graph.createNode('FRAME', sources.id)
    const straight = { x: 0, y: 0 }
    const side = (start: number, end: number) => ({
      start,
      end,
      tangentStart: straight,
      tangentEnd: straight
    })
    const vector = graph.createNode('VECTOR', pageId, {
      vectorNetwork: {
        vertices: [
          { x: 0, y: 0 },
          { x: 10, y: 0 },
          { x: 10, y: 10 }
        ],
        segments: [side(0, 1), side(1, 2), side(2, 0)],
        regions: [
          {
            windingRule: 'NONZERO',
            loops: [[0, 1, 2]],
            fills: [
              {
                type: 'PATTERN',
                color: { r: 0, g: 0, b: 0, a: 1 },
                opacity: 1,
                visible: true,
                sourceNodeId: source.id
              }
            ]
          }
        ]
      }
    })
    const copy = extractExportGraph(graph, { scope: 'selection', nodeIds: [vector.id] }).graph
    expect(copy.getNode(source.id)).toBeDefined()
  })

  test("brings the layer a text range's pattern fill tiles", () => {
    const graph = new SceneGraph()
    const pageId = graph.getPages()[0].id
    const sources = graph.addPage('Sources')
    const source = graph.createNode('FRAME', sources.id)
    const text = graph.createNode('TEXT', pageId, {
      text: 'ab',
      styleRuns: [
        {
          start: 1,
          length: 1,
          style: {
            fills: [
              {
                type: 'PATTERN',
                color: { r: 0, g: 0, b: 0, a: 1 },
                opacity: 1,
                visible: true,
                sourceNodeId: source.id
              }
            ]
          }
        }
      ]
    })
    const copy = extractExportGraph(graph, { scope: 'selection', nodeIds: [text.id] }).graph
    expect(copy.getNode(source.id)).toBeDefined()
  })

  test('brings the layers the pattern fills of text decorations tile', () => {
    const graph = new SceneGraph()
    const pageId = graph.getPages()[0].id
    const sources = graph.addPage('Sources')
    const wholeSource = graph.createNode('FRAME', sources.id)
    const rangeSource = graph.createNode('FRAME', sources.id)
    const pattern = (sourceNodeId: string) => ({
      type: 'PATTERN' as const,
      color: { r: 0, g: 0, b: 0, a: 1 },
      opacity: 1,
      visible: true,
      sourceNodeId
    })
    const text = graph.createNode('TEXT', pageId, {
      text: 'ab',
      textDecoration: 'UNDERLINE',
      textDecorationFills: [pattern(wholeSource.id)],
      styleRuns: [
        { start: 1, length: 1, style: { textDecorationFills: [pattern(rangeSource.id)] } }
      ]
    })
    const copy = extractExportGraph(graph, { scope: 'selection', nodeIds: [text.id] }).graph
    expect(copy.getNode(wholeSource.id)).toBeDefined()
    expect(copy.getNode(rangeSource.id)).toBeDefined()
  })
})
