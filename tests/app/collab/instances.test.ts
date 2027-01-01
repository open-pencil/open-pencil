import { describe, expect, test } from 'bun:test'

import { exportFigFile } from '@open-pencil/core/io/formats/fig'
import { initCodec } from '@open-pencil/kiwi/fig/codec'
import { SceneGraph } from '@open-pencil/scene-graph'
import { recordOwnContent } from '@open-pencil/scene-graph/instances'
import { interactionTargetIds, type Interaction } from '@open-pencil/scene-graph/interactions'
import { createDeferred } from '@open-pencil/std/async'
import { expectDefined, getNodeOrThrow } from '@open-pencil/test-support/assert'

import {
  layerNamed,
  named,
  pageOf,
  saved,
  withFileTabs,
  type FileTab
} from '#tests/helpers/collab/file-room'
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

/** A variant whose text is not its set's default, as an opened file leaves it. */
function createOwnContentMain(graph: SceneGraph, text: string) {
  const pageId = expectDefined(graph.getPages()[0], 'first page').id
  const set = graph.createNode('COMPONENT_SET', pageId, {
    componentPropertyDefinitions: [
      { id: 'label', name: 'Label', type: 'TEXT', defaultValue: 'Default' }
    ]
  })
  const main = graph.createNode('COMPONENT', set.id)
  const label = graph.createNode('TEXT', main.id, {
    text,
    componentPropertyReferences: [{ propertyId: 'label', field: 'TEXT' }]
  })
  recordOwnContent(graph, [label])
  const instance = expectDefined(graph.createInstance(main.id, pageId), 'instance')
  return { label, instance }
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

  test('a peer’s edit of a main leaves its instances at the default an opened file gave them', async () => {
    await withSyncedStores(
      async (stores) => {
        const { graph } = stores.hostStore
        const { label, instance } = createOwnContentMain(graph, 'Own')
        stores.hostSync.syncAllNodesToYjs()
        await settleAll()

        stores.peerStore.graph.updateNode(label.id, { opacity: 0.5 })
        await settleAll()

        for (const shown of [graph, stores.peerStore.graph]) {
          const copy = expectDefined(shown.getChildren(instance.id)[0], 'copy')
          expect([copy.text, copy.opacity]).toEqual(['Default', 0.5])
          expect(getNodeOrThrow(shown, label.id).text).toBe('Own')
        }
      },
      { bindGraphEvents: true }
    )
  })

  test('a peer’s edit of a main’s interactions reaches its instances and leaves them the default', async () => {
    await withSyncedStores(
      async (stores) => {
        const { graph } = stores.hostStore
        const { label, instance } = createOwnContentMain(graph, 'Own')
        const [first, second] = ['First', 'Second'].map((name) =>
          graph.createNode('FRAME', graph.getPages()[0].id, { name })
        )
        const goTo = (targetId: string): Interaction[] => [
          {
            id: '5:1',
            trigger: { type: 'ON_CLICK' },
            actions: [{ type: 'LINK', navigation: 'NAVIGATE', targetId, transition: null }]
          }
        ]
        graph.updateNode(label.id, { interactions: goTo(first.id) })
        const shown = () =>
          [graph, stores.peerStore.graph].map((shared) => {
            const [copy] = shared.getChildren(instance.id)
            return [copy.text, ...interactionTargetIds(copy.interactions)]
          })
        stores.hostSync.syncAllNodesToYjs()
        await settleAll()
        expect(shown()).toEqual([
          ['Default', first.id],
          ['Default', first.id]
        ])

        stores.peerStore.updateNodeWithUndo(label.id, { interactions: goTo(second.id) })
        await settleAll()
        expect(shown()).toEqual([
          ['Default', second.id],
          ['Default', second.id]
        ])
      },
      { bindGraphEvents: true }
    )
  })

  test('a room shared after a main’s text is replaced does not hold it, and an undo brings the default back', async () => {
    await withSyncedStores(
      async (stores) => {
        const { hostStore, hostSync, peerStore, peerDoc } = stores
        const { label, instance } = createOwnContentMain(hostStore.graph, 'Original wording')
        hostStore.updateNodeWithUndo(label.id, { text: 'Replacement' })
        hostStore.flushComponentSync()
        hostSync.syncAllNodesToYjs()
        await settleAll()
        const room = JSON.stringify(peerDoc.getMap('nodes'))
        expect(room).toContain('Replacement')
        expect(room).not.toContain('Original wording')

        const shown = () =>
          [hostStore.graph, peerStore.graph].map(
            (graph) => expectDefined(graph.getChildren(instance.id)[0], 'copy').text
          )
        expect(shown()).toEqual(['Replacement', 'Replacement'])
        hostStore.undoAction()
        await settleAll()
        expect(shown()).toEqual(['Default', 'Default'])
        hostStore.redoAction()
        await settleAll()
        expect(shown()).toEqual(['Replacement', 'Replacement'])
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

/** A page's layers by name. */
function pageLayers(graph: SceneGraph, name: string): string[] {
  const page = expectDefined(
    graph.getPages().find((candidate) => candidate.name === name),
    name
  )
  return graph.getChildren(page.id).map((layer) => layer.name)
}

/** A button component on the cover, and an instance of it on the screens. */
async function instanceFile(): Promise<Uint8Array> {
  await initCodec()
  const graph = new SceneGraph()
  const [cover] = graph.getPages()
  graph.updateNode(cover.id, { name: 'Cover' })
  const button = graph.createNode('COMPONENT', cover.id, { name: 'Button' })
  graph.createNode('RECTANGLE', button.id, { name: 'Face' })
  const screens = graph.addPage('Screens')
  graph.createInstance(button.id, screens.id, { name: 'Primary' })
  return exportFigFile(graph)
}

const RED = { r: 1, g: 0, b: 0, a: 1 }

/** The face inside the instance, whose ID names its place, `I<instance>;<face>`. */
function copiedFace(peer: FileTab) {
  return expectDefined(
    named(peer.store.graph, 'Face').find((layer) => layer.id.startsWith('I')),
    'face in the instance'
  )
}

describe('a layer inside an instance on a page a joining peer has not loaded', () => {
  test('cannot be deleted or moved in the editor', async () => {
    await withFileTabs(await instanceFile(), async (open, settle) => {
      const first = await open()
      await first.store.loadPageNodes(pageOf(first, 'Screens'))
      await settle()
      const face = copiedFace(first)
      first.store.select([face.id])
      first.store.deleteSelected()
      first.store.reorderChildWithUndo(face.id, pageOf(first, 'Screens'), 0)
      expect(first.store.graph.getNode(face.id)?.parentId).toBe(layerNamed(first, 'Primary').id)
    })
  })

  test('keeps an override in the joining peer’s save', async () => {
    await withFileTabs(await instanceFile(), async (open, settle) => {
      const first = await open()
      await first.store.loadPageNodes(pageOf(first, 'Screens'))
      await settle()
      const face = copiedFace(first)
      first.store.updateNodeWithUndo(face.id, {
        fills: [{ type: 'SOLID', color: RED, opacity: 1, visible: true, blendMode: 'NORMAL' }]
      })
      await settle()

      const late = await open()
      await settle()
      expect(late.loaded).toEqual(['Screens'])
      const file = await saved(late)
      expect(file.getNode(face.id)?.fills[0]?.color).toEqual(RED)
    })
  })

  test('is found through its instance when the instance moved off the page', async () => {
    await withFileTabs(await instanceFile(), async (open, settle) => {
      const first = await open()
      await first.store.loadPageNodes(pageOf(first, 'Screens'))
      await settle()
      const face = copiedFace(first).id
      first.store.graph.reparentNode(layerNamed(first, 'Primary').id, pageOf(first, 'Cover'))
      await settle()

      const late = await open()
      await settle()
      expect(late.loaded).toEqual(['Screens'])
      expect(late.store.graph.getNode(face)?.parentId).toBe(layerNamed(late, 'Primary').id)
      expect(pageLayers(await saved(late), 'Cover')).toEqual(['Button', 'Primary'])
      expect(await late.store.pageHoldingNode(face)).toBeNull()
    })
  })

  test('goes with its instance when the instance was deleted', async () => {
    await withFileTabs(await instanceFile(), async (open, settle) => {
      const first = await open()
      await first.store.loadPageNodes(pageOf(first, 'Screens'))
      await settle()
      first.store.select([layerNamed(first, 'Primary').id])
      first.store.deleteSelected()
      await settle()

      const late = await open()
      await settle()
      expect(late.loaded).toEqual(['Screens'])
      expect(pageLayers(await saved(late), 'Screens')).toEqual([])
    })
  })
})

/** A Tabs component inside a Panel component, and an instance of Panel on the screens. */
async function enclosedComponentFile(): Promise<Uint8Array> {
  await initCodec()
  const graph = new SceneGraph()
  const [cover] = graph.getPages()
  graph.updateNode(cover.id, { name: 'Cover' })
  const components = graph.addPage('Components')
  const panel = graph.createNode('COMPONENT', components.id, { name: 'Panel' })
  const tabs = graph.createNode('COMPONENT', panel.id, { name: 'Tabs' })
  graph.createNode('RECTANGLE', tabs.id, { name: 'Face', width: 20 })
  graph.createNode('RECTANGLE', tabs.id, { name: 'Edge', width: 20 })
  const screens = graph.addPage('Screens')
  graph.createInstance(panel.id, screens.id, { name: 'Primary' })
  return exportFigFile(graph)
}

describe('an instance a tab loads before the room’s edit of a component inside its own arrives', () => {
  /** One tab edits the face in Tabs; another loads the screens, then hears the room. */
  async function editedBeforeRoom(
    edit: (graph: SceneGraph, face: string) => void,
    check: (late: FileTab) => Promise<void>
  ) {
    await withFileTabs(await enclosedComponentFile(), async (open, settle) => {
      const first = await open()
      await first.store.loadPageNodes(pageOf(first, 'Components'))
      await settle()
      edit(first.store.graph, layerNamed(first, 'Face').id)
      await settle()

      const room = createDeferred<undefined>()
      const late = await open({ receiveAfter: room.promise })
      await late.store.loadPageNodes(pageOf(late, 'Screens'))
      await settle()
      expect(copiedFace(late).width).toBe(20)
      room.resolve(undefined)
      await settle()
      await check(late)
    })
  }

  test('shows the edit', async () => {
    await editedBeforeRoom(
      (graph, face) => graph.updateNode(face, { width: 77 }),
      async (late) => {
        const widths = named(late.store.graph, 'Face').map((layer) => layer.width)
        expect(widths.length).toBeGreaterThan(1)
        expect(new Set(widths)).toEqual(new Set([77]))
      }
    )
  })

  test('drops a deleted layer, and the document saves', async () => {
    await editedBeforeRoom(
      (graph, face) => graph.deleteNode(face),
      async (late) => {
        expect(named(late.store.graph, 'Face')).toEqual([])
        expect(named(await saved(late), 'Face')).toEqual([])
      }
    )
  })
})
