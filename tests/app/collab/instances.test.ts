import { describe, expect, test } from 'bun:test'

import { expectDefined, getNodeOrThrow } from '@open-pencil/test-support/assert'

import {
  settleGraphSync,
  type SyncedStores,
  withSyncedStores
} from '#tests/helpers/collab/synced-stores'

/** A component holding one rectangle, and an instance of it, on both peers. */
async function seedComponent({ hostStore, hostSync }: SyncedStores) {
  const graph = hostStore.graph
  const pageId = expectDefined(graph.getPages()[0], 'first page').id
  const component = graph.createNode('COMPONENT', pageId, {
    name: 'Button',
    width: 100,
    height: 40
  })
  const label = graph.createNode('RECTANGLE', component.id, {
    name: 'Label',
    width: 60,
    height: 20
  })
  const instance = graph.createInstance(component.id, pageId, { x: 200 })
  hostSync.syncAllNodesToYjs()
  await settleAll()
  return {
    pageId,
    componentId: component.id,
    labelId: label.id,
    instanceId: expectDefined(instance, 'instance').id
  }
}

/** Lets component syncs, the edits they make, and the room's replies run out. */
async function settleAll() {
  for (let i = 0; i < 10; i++) await settleGraphSync()
}

function instanceChildren(stores: SyncedStores, instanceId: string) {
  return [stores.hostStore.graph, stores.peerStore.graph].map(
    (graph) => getNodeOrThrow(graph, instanceId).childIds
  )
}

describe('collab component instances', () => {
  test('a peer does not copy a collaborator’s component edit into instances again', async () => {
    await withSyncedStores(
      async (stores) => {
        const { componentId, instanceId } = await seedComponent(stores)
        const [hostBefore, peerBefore] = instanceChildren(stores, instanceId)
        expect(hostBefore).toHaveLength(1)
        expect(peerBefore).toEqual(hostBefore)

        stores.hostStore.graph.createNode('RECTANGLE', componentId, { name: 'Icon', width: 16 })
        await settleAll()

        const [host, peer] = instanceChildren(stores, instanceId)
        expect(host).toHaveLength(2)
        expect(peer).toEqual(host)
      },
      { bindGraphEvents: true }
    )
  })

  test('moving a component’s layer leaves each instance one copy of it', async () => {
    await withSyncedStores(
      async (stores) => {
        const { labelId, instanceId } = await seedComponent(stores)
        stores.hostStore.graph.updateNode(labelId, { x: 4, y: 3 })
        await settleAll()

        const [host, peer] = instanceChildren(stores, instanceId)
        expect(host).toHaveLength(1)
        expect(peer).toEqual(host)
      },
      { bindGraphEvents: true }
    )
  })

  test('a collaborator’s component edit reaches the instances it synced', async () => {
    await withSyncedStores(
      async (stores) => {
        const { labelId, instanceId } = await seedComponent(stores)
        stores.peerStore.graph.updateNode(labelId, { width: 80 })
        await settleAll()

        for (const graph of [stores.hostStore.graph, stores.peerStore.graph]) {
          const [copyId] = getNodeOrThrow(graph, instanceId).childIds
          expect(getNodeOrThrow(graph, expectDefined(copyId, 'copy')).width).toBe(80)
        }
        const [host, peer] = instanceChildren(stores, instanceId)
        expect(host).toHaveLength(1)
        expect(peer).toEqual(host)
      },
      { bindGraphEvents: true }
    )
  })

  test('undoing a detach puts a layer dropped into the slot back for both peers', async () => {
    await withSyncedStores(
      async (stores) => {
        const { hostStore, hostSync } = stores
        const { graph } = hostStore
        const pageId = expectDefined(graph.getPages()[0], 'first page').id
        const panel = graph.createNode('COMPONENT', pageId, {
          name: 'Panel',
          componentPropertyDefinitions: [
            { id: 'panel:body', name: 'Body', type: 'SLOT', defaultValue: '' }
          ]
        })
        graph.createNode('FRAME', panel.id, {
          name: 'Body',
          componentPropertyReferences: [{ propertyId: 'panel:body', field: 'SLOT_CONTENT' }]
        })
        const instance = expectDefined(graph.createInstance(panel.id, pageId), 'instance')
        const pebble = graph.createNode('RECTANGLE', pageId, { name: 'Pebble' })
        hostSync.syncAllNodesToYjs()
        await settleAll()
        const [slotId] = instance.childIds
        hostStore.reparentNodes([pebble.id], slotId)
        await settleAll()

        hostStore.select([instance.id])
        hostStore.detachInstance()
        await settleAll()
        hostStore.undoAction()
        await settleAll()

        for (const { graph: shared } of [stores.hostStore, stores.peerStore]) {
          expect(getNodeOrThrow(shared, instance.id).childIds).toEqual([slotId])
          expect(getNodeOrThrow(shared, slotId).childIds).toEqual([pebble.id])
          expect(getNodeOrThrow(shared, pebble.id).parentId).toBe(slotId)
        }
      },
      { bindGraphEvents: true }
    )
  })

  test("undoing a detach keeps the order a peer gave the slot's layers meanwhile", async () => {
    await withSyncedStores(
      async (stores) => {
        const { hostStore, peerStore, hostSync } = stores
        const { graph } = hostStore
        const pageId = expectDefined(graph.getPages()[0], 'first page').id
        const panel = graph.createNode('COMPONENT', pageId, {
          name: 'Panel',
          componentPropertyDefinitions: [
            { id: 'panel:body', name: 'Body', type: 'SLOT', defaultValue: '' }
          ]
        })
        const body = graph.createNode('FRAME', panel.id, {
          name: 'Body',
          componentPropertyReferences: [{ propertyId: 'panel:body', field: 'SLOT_CONTENT' }]
        })
        graph.createNode('RECTANGLE', body.id, { name: 'Lamp' })
        const instance = expectDefined(graph.createInstance(panel.id, pageId), 'instance')
        const pebble = graph.createNode('RECTANGLE', pageId, { name: 'Pebble' })
        const leaf = graph.createNode('RECTANGLE', pageId, { name: 'Leaf' })
        hostSync.syncAllNodesToYjs()
        await settleAll()
        const [slotId] = instance.childIds
        hostStore.reparentNodes([pebble.id, leaf.id], slotId)
        await settleAll()

        hostStore.select([instance.id])
        hostStore.detachInstance()
        await settleAll()
        const [detachedSlotId] = getNodeOrThrow(peerStore.graph, instance.id).childIds
        peerStore.reorderChildWithUndo(leaf.id, detachedSlotId, 0)
        await settleAll()
        const namesIn = (shared: typeof graph, id: string) =>
          shared.getChildren(id).map(({ name }) => name)
        expect(namesIn(graph, detachedSlotId)).toEqual(['Leaf', 'Lamp', 'Pebble'])
        hostStore.undoAction()
        await settleAll()

        for (const { graph: shared } of [hostStore, peerStore]) {
          expect(namesIn(shared, slotId)).toEqual(['Leaf', 'Lamp', 'Pebble'])
        }
      },
      { bindGraphEvents: true }
    )
  })
})
