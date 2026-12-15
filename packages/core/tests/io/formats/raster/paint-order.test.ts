import { expect, test } from 'bun:test'

import { SceneGraph } from '@open-pencil/scene-graph'

import { prepareSelectionRenderGraph } from '#core/io/formats/raster/render'
import { extractExportGraph } from '#core/io/subgraph'

test('orders a nested selection past its unrelated siblings', () => {
  const source = new SceneGraph()
  const page = source.getPages()[0]
  const firstFrame = source.createNode('FRAME', page.id)
  const first = source.createNode('RECTANGLE', firstFrame.id)
  source.createNode('RECTANGLE', source.createNode('FRAME', page.id).id)
  const lastFrame = source.createNode('FRAME', page.id)
  const last = source.createNode('RECTANGLE', lastFrame.id)
  const ids = [last.id, first.id]
  const { graph } = extractExportGraph(source, { scope: 'selection', nodeIds: ids })
  prepareSelectionRenderGraph(source, graph, page.id, ids)
  expect(graph.getNode(page.id)?.childIds).toEqual([first.id, last.id])
})
