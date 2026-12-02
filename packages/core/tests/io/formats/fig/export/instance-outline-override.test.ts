import { expect, test } from 'bun:test'

import { exportFigFile } from '@open-pencil/core/io/formats/fig'
import { renderNodesToSVG } from '@open-pencil/core/io/formats/svg'
import { materializeDocument, parseFigBuffer } from '@open-pencil/fig'
import { encodePathCommandsBlob } from '@open-pencil/fig/node-change'
import { initCodec } from '@open-pencil/kiwi/fig/codec'
import { SceneGraph } from '@open-pencil/scene-graph'
import { expectDefined } from '@open-pencil/test-support/assert'

const BLACK = { r: 0, g: 0, b: 0, a: 1 }

const SQUARE = [
  [0, 0],
  [20, 0],
  [20, 20],
  [0, 20]
] as const
const DIAMOND = [
  [10, 0],
  [20, 10],
  [10, 20],
  [0, 10]
] as const

/** A closed outline through `points`; the encoder flips y, as glyph outlines are y-up. */
function outline(points: readonly (readonly [number, number])[]) {
  const commandsBlob = encodePathCommandsBlob([
    ...points.map(([x, y], index) => ({
      type: index === 0 ? ('M' as const) : ('L' as const),
      x,
      y: -y
    })),
    { type: 'Z' as const }
  ])
  return [{ windingRule: 'NONZERO' as const, commandsBlob }]
}

async function reopenedInstanceSVG(graph: SceneGraph): Promise<string> {
  await initCodec()
  const bytes = await exportFigFile(graph)
  const parsed = parseFigBuffer(bytes.slice().buffer as ArrayBuffer)
  const reopened = materializeDocument(parsed.nodeChanges, parsed.blobs, { derivedBounds: true })
  const instance = expectDefined(
    [...reopened.graph.nodes.values()].find((node) => node.type === 'INSTANCE')
  )
  const page = expectDefined(reopened.graph.getPages()[0])
  return expectDefined(renderNodesToSVG(reopened.graph, page.id, [instance.id]))
}

test('an instance layer keeps its own outlines after saving and reopening', async () => {
  const graph = new SceneGraph()
  const page = graph.getPages()[0]
  const component = graph.createNode('COMPONENT', page.id, { width: 20, height: 20 })
  graph.createNode('VECTOR', component.id, {
    width: 20,
    height: 20,
    fills: [{ type: 'SOLID', color: BLACK, opacity: 1, visible: true }],
    strokes: [
      { type: 'SOLID', color: BLACK, opacity: 1, visible: true, weight: 2, align: 'CENTER' }
    ],
    fillGeometry: outline(SQUARE),
    strokeGeometry: outline(SQUARE)
  })
  const instance = expectDefined(graph.createInstance(component.id, page.id, { x: 40 }))
  const [layer] = graph.getChildren(instance.id)
  // The instance's copy is reshaped: its outlines are no longer the component's.
  graph.updateNode(layer.id, { fillGeometry: outline(DIAMOND), strokeGeometry: outline(DIAMOND) })
  expect(renderNodesToSVG(graph, page.id, [instance.id])).toContain('M10 0L20 10L10 20L0 10')

  const svg = await reopenedInstanceSVG(graph)

  expect(svg).toContain('M10 0L20 10L10 20L0 10')
  expect(svg).not.toContain('L20 0L20 20')
})
