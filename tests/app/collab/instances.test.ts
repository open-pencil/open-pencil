import { describe, expect, test } from 'bun:test'

import { exportFigFile } from '@open-pencil/core/io/formats/fig'
import { initCodec } from '@open-pencil/kiwi/fig/codec'
import { SceneGraph } from '@open-pencil/scene-graph'
import { recordOwnContent } from '@open-pencil/scene-graph/instances'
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
