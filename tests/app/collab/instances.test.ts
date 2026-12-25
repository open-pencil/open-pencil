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

  test('an edit on either side leaves a swapped nested instance at the size of what it shows', async () => {
    await withSyncedStores(
      async (stores) => {
        const { graph } = stores.hostStore
        const pageId = expectDefined(graph.getPages()[0], 'first page').id
        const badge = (name: string, width: number) =>
          graph.createNode('COMPONENT', pageId, { name, width, height: 20 })
        const small = badge('Small', 32)
        const wide = badge('Wide', 96)
        const row = graph.createNode('COMPONENT', pageId, { name: 'Row', width: 200, height: 40 })
        const dot = graph.createNode('ELLIPSE', row.id, { name: 'Dot', width: 20, height: 20 })
        const template = expectDefined(graph.createInstance(small.id, row.id), 'template')
        const placed = expectDefined(graph.createInstance(row.id, pageId), 'placed row')
        const copyId = expectDefined(placed.childIds[1], 'copy')
        graph.swapInstanceComponent(copyId, wide.id)
        stores.hostSync.syncAllNodesToYjs()
        await settleAll()
        const dotCopyId = expectDefined(placed.childIds[0], 'copy of the dot')
        const sides = [stores.hostStore.graph, stores.peerStore.graph]
        const widths = () => sides.map((side) => getNodeOrThrow(side, copyId).width)
        const opacities = () => sides.map((side) => getNodeOrThrow(side, dotCopyId).opacity)

        stores.hostStore.updateNodeWithUndo(dot.id, { opacity: 0.5 })
        await settleAll()
        expect(opacities()).toEqual([0.5, 0.5])
        expect(widths()).toEqual([96, 96])
        stores.peerStore.updateNodeWithUndo(dot.id, { opacity: 0.25 })
        await settleAll()
        expect(opacities()).toEqual([0.25, 0.25])
        expect(widths()).toEqual([96, 96])

        stores.peerStore.updateNodeWithUndo(template.id, { width: 50 })
        await settleAll()
        stores.hostStore.updateNodeWithUndo(small.id, { width: 50 })
        await settleAll()
        expect(widths()).toEqual([50, 50])
      },
      { bindGraphEvents: true }
    )
  })
})
