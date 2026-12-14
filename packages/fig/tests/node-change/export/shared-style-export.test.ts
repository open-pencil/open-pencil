import { expect, test } from 'bun:test'

import { buildComponentPropIndex, FigBlobTable, sceneNodeToKiwi } from '#fig/node-change/index'

import { SceneGraph } from '@open-pencil/scene-graph'

test('writing styled records separately looks up the current style without scanning every layer', () => {
  class CountingGraph extends SceneGraph {
    scans = 0
    override getAllNodes() {
      this.scans++
      return super.getAllNodes()
    }
  }
  const graph = new CountingGraph()
  const page = graph.getPages()[0]
  const style = graph.createNode('RECTANGLE', page.id, {
    sharedStyleType: 'FILL',
    internalOnly: true
  })
  const id = 'style:brand'
  graph.updateNode(style.id, { source: { ...style.source, id } })
  const layers = Array.from({ length: 12 }, () =>
    graph.createNode('RECTANGLE', page.id, { fillStyleId: id })
  )
  const guid = { sessionID: 0, localID: 42 }
  const options = {
    componentPropertyDefinitionsById: buildComponentPropIndex(graph),
    nodeIdToGuid: new Map([[style.id, guid]]),
    writeChildren: false
  }
  const blobs = new FigBlobTable()
  const counter = { value: 100 }
  const parent = { sessionID: 0, localID: 1 }
  for (const version of [undefined, 'first', 'second']) {
    const assetRef = { key: 'library', version }
    if (version)
      graph.updateNode(style.id, {
        source: { ...style.source, fig: { ...style.source.fig, rawNodeFields: assetRef } }
      })
    const before = graph.scans
    for (const [index, layer] of layers.entries()) {
      const [record] = sceneNodeToKiwi(layer, parent, index, counter, graph, blobs, options)
      expect(record.styleIdForFill).toEqual(version ? { assetRef } : { guid })
    }
    expect(graph.scans - before).toBeLessThanOrEqual(2)
  }
})
