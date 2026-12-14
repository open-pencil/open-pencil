import { beforeAll, expect, test } from 'bun:test'

import { FigmaAPI, type FigmaInstanceNode } from '@open-pencil/core/figma-api'
import { exportFigFile, parseFigFile } from '@open-pencil/core/io/formats/fig'
import { parseFigBuffer } from '@open-pencil/fig'
import { derivedSymbolDataOf } from '@open-pencil/fig/instance-overrides'
import { initCodec } from '@open-pencil/kiwi/fig/codec'
import { guidToString } from '@open-pencil/kiwi/fig/guid'
import { SceneGraph, type SceneNode } from '@open-pencil/scene-graph'
import { createComponentPropertyId } from '@open-pencil/scene-graph/components'
import { expectDefined } from '@open-pencil/test-support/assert'

beforeAll(async () => {
  await initCodec()
})

function label(graph: SceneGraph, id: string) {
  const [wrapper] = graph.getChildren(id)
  return graph.getChildren(wrapper.id)[0]
}

function setLabel(graph: SceneGraph, id: string, value: string) {
  const instance = new FigmaAPI(graph).wrapNode(id) as FigmaInstanceNode
  const key = expectDefined(
    Object.keys(instance.componentProperties).find(
      (k) => instance.componentProperties[k].type === 'TEXT'
    )
  )
  instance.setProperties({ [key]: value })
  expect(label(graph, id).text).toBe(value)
}

function shape(node: SceneNode) {
  return (
    node.derivedTextGlyphs?.map(({ firstCharacter, x, y, fontSize, commandsBlob }) => ({
      firstCharacter,
      x,
      y,
      fontSize,
      commandsBlob
    })) ?? []
  )
}

function authored() {
  const graph = new SceneGraph()
  const page = graph.getPages()[0].id
  const title = createComponentPropertyId()
  const master = graph.createNode('COMPONENT', page, {
    name: 'Badge',
    componentPropertyDefinitions: [{ id: title, type: 'TEXT', name: 'Title', defaultValue: 'A' }]
  })
  const frame = graph.createNode('FRAME', master.id)
  const source = graph.createNode('TEXT', frame.id, {
    text: 'A',
    componentPropertyReferences: [{ field: 'TEXT', propertyId: title }]
  })
  function place(text: string, x: number) {
    const copy = expectDefined(graph.createInstance(master.id, page, { x }))
    setLabel(graph, copy.id, text)
    const child = label(graph, copy.id)
    graph.updateNode(child.id, {
      derivedTextGlyphs: Array.from(text, (_, i) => ({
        firstCharacter: i,
        x: 4 * i,
        y: 11,
        fontSize: 12,
        advance: 4,
        commandsBlob: Uint8Array.of(1, 0, 0, 0, 0, 0, 0, 0, 0, 2, 0, 0, 0, 63, 0, 0, 0, 63, 0)
      }))
    })
    const expected = shape(child)
    expect(expected).toHaveLength(text.length)
    return { id: copy.id, expected }
  }
  const edited = place('BC', 120),
    neighbor = place('DEF', 240)
  const inherited = expectDefined(graph.createInstance(master.id, page))
  return { graph, edited, neighbor, inherited, source }
}

test('saving instance glyphs does not write text direction into the live layer', async () => {
  const { graph, edited } = authored()
  const child = label(graph, edited.id)
  const glyphs = child.derivedTextGlyphs
  graph.updateNode(child.id, { textDirection: 'RTL' })
  graph.updateNode(child.id, { derivedTextGlyphs: glyphs })
  expect(shape(child)).toHaveLength(2)
  const before = structuredClone(child.pluginData)
  await exportFigFile(graph)
  expect(child.pluginData).toEqual(before)
})

for (const replacement of ['!', '']) {
  test(`instance text keeps its own glyphs until its property changes to ${JSON.stringify(replacement)}`, async () => {
    const { graph, edited, neighbor, inherited, source } = authored()
    let current = graph
    for (let pass = 0; pass < 4; pass++) {
      if (pass === 2) {
        setLabel(current, edited.id, replacement)
        expect(shape(label(current, edited.id))).toEqual([])
      }
      if (pass === 1) current.updateNode(edited.id, { opacity: 0.625 })
      const bytes = await exportFigFile(current)
      const { nodeChanges } = parseFigBuffer(bytes.slice().buffer)
      const runs = new Map<string, number[]>()
      for (const n of nodeChanges) {
        if (n.type !== 'INSTANCE' || !n.guid) continue
        const entries = derivedSymbolDataOf(n).filter((e) => e.derivedTextData)
        for (const entry of entries)
          expect(entry.guidPath?.guids?.map(guidToString)).toEqual([source.id])
        runs.set(
          guidToString(n.guid),
          entries.map((e) => e.derivedTextData?.glyphs?.length ?? 0)
        )
      }
      expect(runs.get(edited.id)).toEqual(pass < 2 ? [2] : [])
      expect(runs.get(neighbor.id)).toEqual([3])
      expect(runs.get(inherited.id)).toEqual([])
      current = await parseFigFile(bytes.slice().buffer)
      const a = label(current, edited.id),
        b = label(current, neighbor.id)
      expect(a.text).toBe(pass < 2 ? 'BC' : replacement)
      expect(shape(a)).toEqual(pass < 2 ? edited.expected : [])
      expect(b.text).toBe('DEF')
      expect(shape(b)).toEqual(neighbor.expected)
      expect(label(current, inherited.id).text).toBe('A')
    }
  })
}
