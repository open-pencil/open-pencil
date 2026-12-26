import { expect, test } from 'bun:test'

import { exportFigFile, parseFigFile } from '@open-pencil/core/io/formats/fig'
import type { SceneGraph } from '@open-pencil/scene-graph'
import { slotPropertyId } from '@open-pencil/scene-graph/slots'
import { expectDefined } from '@open-pencil/test-support/assert'

import {
  settleGraphSync,
  withSyncedStores,
  type SyncedStores
} from '#tests/helpers/collab/synced-stores'

async function settleAll() {
  for (let i = 0; i < 10; i++) await settleGraphSync()
}

const firstPage = (graph: SceneGraph) => expectDefined(graph.getPages().at(0), 'page').id

function slotIn(graph: SceneGraph, instanceId: string) {
  const layers = graph.flattenTree(instanceId).map(({ node }) => node)
  return expectDefined(
    layers.find((node) => slotPropertyId(node)),
    'slot'
  )
}

/** A Card with a slot holding a frame with a component `Held`, an instance of it, and an `Item`. */
async function seed({ hostStore, hostSync }: SyncedStores): Promise<string> {
  const { graph } = hostStore
  const page = firstPage(graph)
  const card = graph.createNode('COMPONENT', page, {
    name: 'Card',
    componentPropertyDefinitions: [{ id: 'body', name: 'Body', type: 'SLOT', defaultValue: '' }]
  })
  const body = graph.createNode('FRAME', card.id, {
    name: 'Body',
    componentPropertyReferences: [{ propertyId: 'body', field: 'SLOT_CONTENT' }]
  })
  const frame = graph.createNode('FRAME', body.id, { name: 'Frame' })
  graph.createNode('COMPONENT', frame.id, { name: 'Held', width: 10, height: 10 })
  graph.createNode('COMPONENT', page, { name: 'Item', x: 500, width: 10, height: 10 })
  const instance = expectDefined(graph.createInstance(card.id, page, { name: 'Use' }))
  hostSync.syncAllNodesToYjs()
  await settleAll()
  return instance.id
}

const layers = (graph: SceneGraph, id: string) =>
  graph.flattenTree(id).map(({ node }) => `${node.type} ${node.name}`)

test('a cut component pasted into an edited slot is on the page for every peer, whose file opens', async () => {
  await withSyncedStores(
    async (stores) => {
      const instanceId = await seed(stores)
      const { hostStore, peerStore } = stores
      const page = firstPage(hostStore.graph)
      const item = hostStore.graph.getChildren(page).find((node) => node.name === 'Item')
      hostStore.select([expectDefined(item).id])
      const { snapshot } = await hostStore.prepareCopy()
      hostStore.deleteSelected()
      hostStore.createShape(
        'RECTANGLE',
        0,
        0,
        10,
        10,
        slotIn(hostStore.graph, instanceId).id,
        'Drawn'
      )
      hostStore.select([slotIn(hostStore.graph, instanceId).id])
      await hostStore.pasteSnapshot(expectDefined(snapshot))
      await settleAll()

      for (const { graph } of [hostStore, peerStore]) {
        expect(layers(graph, slotIn(graph, instanceId).id)).toEqual([
          'FRAME Frame',
          'INSTANCE Held',
          'RECTANGLE Drawn'
        ])
        expect(graph.getChildren(page).map((node) => `${node.type} ${node.name}`)).toEqual([
          'COMPONENT Card',
          'INSTANCE Use',
          'COMPONENT Item'
        ])
        const bytes = await exportFigFile(graph)
        const opened = await parseFigFile(bytes.slice().buffer)
        expect(layers(opened, firstPage(opened))).toEqual(layers(graph, page))
      }
    },
    { bindGraphEvents: true }
  )
})
