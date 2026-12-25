import { expect, test } from 'bun:test'

import { exportFigFile, parseFigFile } from '@open-pencil/core/io/formats/fig'
import { computeAllLayouts } from '@open-pencil/core/layout'
import { SceneGraph } from '@open-pencil/scene-graph'
import {
  connectorSublayers,
  createConnector,
  freeEndpoint
} from '@open-pencil/scene-graph/connectors'
import { createSticky, stickySublayers } from '@open-pencil/scene-graph/generated'
import { expectDefined } from '@open-pencil/test-support/assert'
import { uint8ArrayToArrayBuffer } from '@open-pencil/test-support/paths'

test('a sticky and a connector in a component keep their layers through two saves', async () => {
  const authored = new SceneGraph()
  const [page] = authored.getPages()
  const component = authored.createNode('COMPONENT', page.id, { width: 600, height: 400 })
  createSticky(authored, component.id, { text: 'Note', author: 'Ada' })
  createConnector(authored, component.id, {
    start: freeEndpoint(300, 0),
    end: freeEndpoint(390, 90),
    text: 'Next'
  })
  expectDefined(authored.createInstance(component.id, page.id))

  let graph = authored
  for (let save = 0; save < 2; save++) {
    graph = await parseFigFile(uint8ArrayToArrayBuffer(await exportFigFile(graph)))
    // A connector saved before its label is shaped has no route, and layout gives it one.
    computeAllLayouts(graph, graph.getPages()[0].id)
    const holders = graph.getChildren(graph.getPages()[0].id)
    expect(holders.map((holder) => holder.type)).toEqual(['COMPONENT', 'INSTANCE'])
    for (const holder of holders) {
      const [sticky, connector] = graph.getChildren(holder.id)
      expect([sticky.type, connector.type]).toEqual(['STICKY', 'CONNECTOR'])
      expect(stickySublayers(graph, sticky)).toMatchObject({
        body: { text: 'Note' },
        author: { text: 'Ada' }
      })
      const drawn = expectDefined(connectorSublayers(graph, connector))
      expect(drawn.label.text).toBe('Next')
      expect(drawn.line.vectorNetwork?.vertices.length).toBeGreaterThan(1)
    }
  }
})
