import { describe, expect, test } from 'bun:test'

import type { SceneNode } from '@open-pencil/scene-graph'
import { getNodeOrThrow } from '@open-pencil/test-support/assert'

import {
  cancelMove,
  duplicateAndDrag,
  handleMoveMove,
  handleMoveUp
} from '#vue/shared/input/move/drag'

import {
  expectSameLayerTree,
  settleGraphSync,
  withSyncedStores,
  type SyncedStores
} from '#tests/helpers/collab/synced-stores'

const TARGETS: [string, Partial<SceneNode>][] = [
  ['an auto layout row', { layoutMode: 'HORIZONTAL' }],
  ['a wrapped row', { layoutMode: 'HORIZONTAL', layoutWrap: 'WRAP' }],
  ['a grid', { layoutMode: 'GRID' }],
  ['a frame', {}]
]

async function settleAll() {
  for (let i = 0; i < 10; i++) {
    await settleGraphSync()
  }
}

describe('undoing an Alt drag of two layers takes the copies away for every peer', () => {
  test.each(TARGETS)('in %s', async (_name, props) => {
    await withSyncedStores(
      async (stores) => {
        const { hostStore, peerStore, hostSync } = stores
        const { graph } = hostStore
        const pageId = hostStore.state.currentPageId
        const size = { width: 40, height: 40 }
        const box = { x: 300, width: 160, height: 200 }
        const target = graph.createNode('FRAME', pageId, { ...box, ...props })
        const [first, second, third] = [0, 50, 100].map(
          (x) => graph.createNode('RECTANGLE', target.id, { x, ...size }).id
        )
        hostStore.runLayoutForNode(target.id)
        hostSync.syncAllNodesToYjs()
        await settleAll()
        const layerCount = async () => {
          await settleAll()
          return expectSameLayerTree(stores, [pageId]).size
        }
        const before = await layerCount()

        hostStore.select([first, second])
        const { drag } = duplicateAndDrag(320, 20, 320, 20, hostStore)
        handleMoveMove(drag, 430, 170, 430, 170, hostStore)
        handleMoveUp(drag, hostStore)
        expect(await layerCount()).toBe(before + 2)

        peerStore.graph.updateNode(third, { name: 'Renamed' })
        await settleAll()
        hostStore.undoAction()
        expect(await layerCount()).toBe(before)
        expect(getNodeOrThrow(graph, third).name).toBe('Renamed')
        hostStore.redoAction()
        expect(await layerCount()).toBe(before + 2)
      },
      { bindGraphEvents: true }
    )
  })
})

/** Frames `Source` and `Target` with layers in them, and an empty `Elsewhere`, for both peers. */
async function framesRoom(stores: SyncedStores, target: Partial<SceneNode>) {
  const { hostStore, hostSync } = stores
  const { graph } = hostStore
  const pageId = hostStore.state.currentPageId
  hostStore.state.snappingPreferences = { geometry: false, objects: false, pixelGrid: false }
  const frame = (name: string, x: number, props: Partial<SceneNode> = {}) =>
    graph.createNode('FRAME', pageId, { name, x, width: 200, height: 200, ...props }).id
  const layers = (parentId: string, names: string[]) =>
    names.map(
      (name, i) =>
        graph.createNode('RECTANGLE', parentId, { name, x: i * 50, width: 40, height: 40 }).id
    )
  const ids = {
    Source: frame('Source', 0),
    Target: frame('Target', 300, target),
    Elsewhere: frame('Elsewhere', 900)
  }
  const [picked, sourceSibling] = layers(ids.Source, ['Picked', 'Beside'])
  const [first, targetSibling] = layers(ids.Target, ['First', 'Second', 'Third'])
  hostStore.runLayoutForNode(ids.Target)
  hostSync.syncAllNodesToYjs()
  await settleAll()

  const contents = async () => {
    await settleAll()
    const present = Object.entries(ids).filter(([, id]) => graph.getNode(id))
    expectSameLayerTree(stores, [pageId])
    return Object.fromEntries(
      present.map(([name, id]) => [name, graph.getChildren(id).map((layer) => layer.name)])
    )
  }
  const altDragIntoTarget = async (id: string) => {
    const { x, y } = graph.getAbsolutePosition(id)
    hostStore.select([id])
    const { drag } = duplicateAndDrag(x + 20, y + 20, x + 20, y + 20, hostStore)
    handleMoveMove(drag, 395, 30, 395, 30, hostStore)
    handleMoveUp(drag, hostStore)
    await settleAll()
  }
  return { ids, picked, sourceSibling, first, targetSibling, contents, altDragIntoTarget }
}

type FramesRoom = Awaited<ReturnType<typeof framesRoom>>

type PeerEditCase = {
  name: string
  copied: 'picked' | 'first'
  edit: (peer: SyncedStores['peerStore'], room: FramesRoom) => void
  others: Record<string, string[]>
}

const PEER_EDITS: PeerEditCase[] = [
  {
    name: 'moves a layer out of the frame the copy came from',
    copied: 'picked',
    edit: ({ graph }, { ids, sourceSibling }) => graph.reparentNode(sourceSibling, ids.Elsewhere),
    others: { Source: ['Picked'], Target: ['First', 'Second', 'Third'], Elsewhere: ['Beside'] }
  },
  {
    name: 'moves a layer out of the frame the copy went to',
    copied: 'picked',
    edit: ({ graph }, { ids, targetSibling }) => graph.reparentNode(targetSibling, ids.Elsewhere),
    others: { Source: ['Picked', 'Beside'], Target: ['First', 'Third'], Elsewhere: ['Second'] }
  },
  {
    name: 'moves a layer out of the frame the copy stayed in',
    copied: 'first',
    edit: ({ graph }, { ids, targetSibling }) => graph.reparentNode(targetSibling, ids.Elsewhere),
    others: { Source: ['Picked', 'Beside'], Target: ['First', 'Third'], Elsewhere: ['Second'] }
  },
  {
    name: 'deletes the frame the copy came from',
    copied: 'picked',
    edit: ({ graph }, { ids }) => graph.deleteNode(ids.Source),
    others: { Target: ['First', 'Second', 'Third'], Elsewhere: [] }
  }
]

describe.each([
  ['an auto layout row', { layoutMode: 'HORIZONTAL' }],
  ['a frame', {}]
] as [string, Partial<SceneNode>][])(
  'undo and redo of an Alt drag into %s touch only the copy after a peer',
  (_name, target) => {
    test.each(PEER_EDITS)('$name', async ({ copied, edit, others }) => {
      await withSyncedStores(
        async (stores) => {
          const { hostStore, peerStore } = stores
          const room = await framesRoom(stores, target)
          await room.altDragIntoTarget(room[copied])
          edit(peerStore, room)
          const withCopy = await room.contents()
          expect(withCopy.Target).toHaveLength(others.Target.length + 1)

          for (let round = 0; round < 2; round++) {
            hostStore.undoAction()
            expect(await room.contents()).toEqual(others)
            hostStore.redoAction()
            expect(await room.contents()).toEqual(withCopy)
          }
        },
        { bindGraphEvents: true }
      )
    })
  }
)

type CardRoom = Awaited<ReturnType<typeof cardRoom>>

/** A frame `Card` holding `Title` and `Icon`, a `Note` beside it, and somewhere to drop the copy. */
async function cardRoom(stores: SyncedStores, target: Partial<SceneNode> | null) {
  const { hostStore, hostSync } = stores
  const { graph } = hostStore
  const pageId = hostStore.state.currentPageId
  hostStore.state.snappingPreferences = { geometry: false, objects: false, pixelGrid: false }
  const frame = (name: string, x: number, props: Partial<SceneNode> = {}) =>
    graph.createNode('FRAME', pageId, { name, x, width: 200, height: 200, ...props }).id
  const layer = (parentId: string, name: string, x: number) =>
    graph.createNode('RECTANGLE', parentId, { name, x, width: 20, height: 20 }).id
  const card = frame('Card', 0, { width: 60, height: 60 })
  layer(card, 'Title', 0)
  layer(card, 'Icon', 30)
  const note = graph.createNode('RECTANGLE', pageId, { name: 'Note', x: 100, y: 400 }).id
  const elsewhere = frame('Elsewhere', 900)
  if (target) {
    const targetId = frame('Target', 300, target)
    layer(targetId, 'First', 0)
    hostStore.runLayoutForNode(targetId)
  }
  hostSync.syncAllNodesToYjs()
  await settleAll()

  const outline = (id: string): string => {
    const { name, childIds } = getNodeOrThrow(graph, id)
    return childIds.length === 0 ? name : `${name}(${childIds.map(outline).join(' ')})`
  }
  const layers = async () => {
    await settleAll()
    expectSameLayerTree(stores, [pageId])
    return getNodeOrThrow(graph, pageId).childIds.map(outline)
  }
  const altDragCard = async (whileDragging: (copyId: string) => void) => {
    hostStore.select([card])
    const { drag, originals } = duplicateAndDrag(50, 50, 50, 50, hostStore)
    handleMoveMove(drag, 390, 120, 390, 120, hostStore)
    await settleAll()
    const [copyId] = originals.keys()
    whileDragging(copyId)
    await settleAll()
    handleMoveUp(drag, hostStore)
  }
  return { note, elsewhere, layers, altDragCard }
}

type EditDuringDrag = {
  name: string
  edit: (peer: SyncedStores['peerStore'], copyId: string, room: CardRoom) => void
  copy: string
  /** What undo leaves where the copy was. */
  left: string[]
  redone: string
  others?: string[]
}

const EDITS_DURING_DRAG: EditDuringDrag[] = [
  {
    name: 'moves a layer into the copy',
    edit: ({ graph }, copyId, { note }) => graph.reparentNode(note, copyId),
    copy: 'Card(Title Icon Note)',
    left: ['Note'],
    redone: 'Card(Title Icon)',
    others: ['Elsewhere']
  },
  {
    name: 'creates a layer in the copy',
    edit: ({ graph }, copyId) => graph.createNode('ELLIPSE', copyId, { name: 'Dot' }),
    copy: 'Card(Title Icon Dot)',
    left: ['Dot'],
    redone: 'Card(Title Icon)'
  },
  {
    name: 'moves a copied layer out of the copy',
    edit: ({ graph }, copyId, { elsewhere }) =>
      graph.reparentNode(getNodeOrThrow(graph, copyId).childIds[0], elsewhere),
    copy: 'Card(Icon)',
    left: [],
    redone: 'Card(Icon)',
    others: ['Note', 'Elsewhere(Title)']
  },
  {
    name: 'puts a copied layer into a frame of theirs in the copy',
    edit: ({ graph }, copyId) => {
      const [title] = getNodeOrThrow(graph, copyId).childIds
      graph.reparentNode(title, graph.createNode('FRAME', copyId, { name: 'Wrap' }).id)
    },
    copy: 'Card(Icon Wrap(Title))',
    left: ['Wrap(Title)'],
    redone: 'Card(Icon)'
  }
]

describe.each([
  ['an auto layout row', { layoutMode: 'HORIZONTAL' }],
  ['a frame', {}],
  ['the page', null]
] as [string, Partial<SceneNode> | null][])(
  'undoing an Alt drag into %s keeps what a peer did to the copy during it',
  (_name, target) => {
    test.each(EDITS_DURING_DRAG)('$name', async ({ edit, copy, left, redone, others }) => {
      await withSyncedStores(
        async (stores) => {
          const { hostStore, peerStore } = stores
          const room = await cardRoom(stores, target)
          const page = (...landed: string[]) => [
            'Card(Title Icon)',
            ...(others ?? ['Note', 'Elsewhere']),
            ...(target ? [`Target(${['First', ...landed].join(' ')})`] : landed)
          ]
          await room.altDragCard((copyId) => edit(peerStore, copyId, room))
          expect(await room.layers()).toEqual(page(copy))

          for (let round = 0; round < 2; round++) {
            hostStore.undoAction()
            expect(await room.layers()).toEqual(page(...left))
            hostStore.redoAction()
            expect(await room.layers()).toEqual(page(redone, ...left))
          }
        },
        { bindGraphEvents: true }
      )
    })
  }
)

test('a layer a peer moved into the copy stays where it is on the canvas after undo', async () => {
  await withSyncedStores(
    async (stores) => {
      const { hostStore, peerStore } = stores
      const room = await cardRoom(stores, {})
      await room.altDragCard((copyId) => peerStore.graph.reparentNode(room.note, copyId))
      const dropped = hostStore.graph.getAbsolutePosition(room.note)
      hostStore.undoAction()
      await settleAll()
      expect(hostStore.graph.getAbsolutePosition(room.note)).toEqual(dropped)
      expect(peerStore.graph.getAbsolutePosition(room.note)).toEqual(dropped)
    },
    { bindGraphEvents: true }
  )
})

test('a layer a peer adds to the component during the drag goes and returns with the copied instance', async () => {
  await withSyncedStores(
    async (stores) => {
      const { hostStore, peerStore } = stores
      const { graph } = hostStore
      const pageId = hostStore.state.currentPageId
      const room = await cardRoom(stores, null)
      const button = graph.createNode('COMPONENT', pageId, { name: 'Button', y: 600 }).id
      graph.createNode('RECTANGLE', button, { name: 'Label' })
      const instance = graph.createInstance(button, room.elsewhere, { name: 'Used' })
      expect(instance).not.toBeNull()
      await settleAll()
      hostStore.select(instance ? [instance.id] : [])
      const { drag } = duplicateAndDrag(910, 10, 910, 10, hostStore)
      handleMoveMove(drag, 400, 400, 400, 400, hostStore)
      await settleAll()
      peerStore.graph.createNode('ELLIPSE', button, { name: 'Badge' })
      await settleAll()
      handleMoveUp(drag, hostStore)

      const before = [
        'Card(Title Icon)',
        'Note',
        'Elsewhere(Used(Label Badge))',
        'Button(Label Badge)'
      ]
      for (let round = 0; round < 2; round++) {
        hostStore.undoAction()
        expect(await room.layers()).toEqual(before)
        hostStore.redoAction()
        expect(await room.layers()).toEqual([...before, 'Used(Label Badge)'])
      }
    },
    { bindGraphEvents: true }
  )
})

/** A `Card` with a `Body` frame in it and a `Beside` after it, in a frame `Holder` or on the page. */
async function heldCardRoom(stores: SyncedStores, holder: Partial<SceneNode> | null) {
  const { hostStore, hostSync } = stores
  const { graph } = hostStore
  const pageId = hostStore.state.currentPageId
  hostStore.state.snappingPreferences = { geometry: false, objects: false, pixelGrid: false }
  const note = graph.createNode('RECTANGLE', pageId, { name: 'Note', x: 700, y: 400 }).id
  const box = { name: 'Holder', width: 500, height: 300 }
  const holderId = holder ? graph.createNode('FRAME', pageId, { ...box, ...holder }).id : pageId
  const size = { width: 60, height: 60 }
  const card = graph.createNode('FRAME', holderId, { name: 'Card', ...size }).id
  const body = graph.createNode('FRAME', card, { name: 'Body', width: 40, height: 40 }).id
  graph.createNode('RECTANGLE', body, { name: 'Title', width: 20, height: 20 })
  graph.createNode('RECTANGLE', holderId, { name: 'Beside', x: 100, ...size })
  hostStore.runLayoutForNode(holderId)
  hostSync.syncAllNodesToYjs()
  await settleAll()
  return { note, holderId, card }
}

const PLACES_IN_COPY: [
  string,
  (graph: SyncedStores['peerStore']['graph'], copy: string) => string
][] = [
  ['the copy', (_graph, copyId) => copyId],
  ['a frame in the copy', (graph, copyId) => getNodeOrThrow(graph, copyId).childIds[0]]
]

describe.each([
  ['the page', null, 300],
  ['a frame', {}, 300],
  ['an auto layout row, along it', { layoutMode: 'HORIZONTAL' }, 200],
  ['an auto layout row, out of it', { layoutMode: 'HORIZONTAL' }, 650],
  ['an auto layout row, pressed only', { layoutMode: 'HORIZONTAL' }, 11]
] as [string, Partial<SceneNode> | null, number][])(
  'cancelling an Alt drag in %s keeps what a peer put into',
  (_name, holder, pointerX) => {
    test.each(PLACES_IN_COPY)('%s', async (_place, placeIn) => {
      await withSyncedStores(
        async (stores) => {
          const { hostStore, peerStore } = stores
          const { graph } = hostStore
          const peer = peerStore.graph
          const { note, holderId, card } = await heldCardRoom(stores, holder)
          const before = [...getNodeOrThrow(graph, holderId).childIds]

          hostStore.select([card])
          const { drag, originals } = duplicateAndDrag(10, 10, 10, 10, hostStore)
          handleMoveMove(drag, pointerX, 10, pointerX, 10, hostStore)
          await settleAll()
          const [copyId] = originals.keys()
          peer.reparentNode(note, placeIn(peer, copyId))
          const later = peer.createNode('RECTANGLE', holderId, { name: 'Later' }).id
          await settleAll()
          const shown = graph.getAbsolutePosition(note)
          cancelMove(drag, hostStore)
          await settleAll()

          expectSameLayerTree(stores, [hostStore.state.currentPageId])
          expect(graph.getNode(copyId)).toBeUndefined()
          expect(getNodeOrThrow(graph, holderId).childIds).toEqual([
            ...before.filter((id) => id !== note),
            note,
            later
          ])
          expect(peer.getAbsolutePosition(note)).toEqual(graph.getAbsolutePosition(note))
          if (!holder?.layoutMode) {
            expect(graph.getAbsolutePosition(note)).toEqual(shown)
          }
          expect([...hostStore.state.selectedIds]).toEqual([card])
          expect(hostStore.undo.canUndo).toBe(false)
        },
        { bindGraphEvents: true }
      )
    })
  }
)

test('an Alt press released in place keeps a layer a peer put into the copy', async () => {
  await withSyncedStores(
    async (stores) => {
      const { hostStore, peerStore } = stores
      const { note, holderId, card } = await heldCardRoom(stores, { layoutMode: 'HORIZONTAL' })
      hostStore.select([card])
      const { drag, originals } = duplicateAndDrag(10, 10, 10, 10, hostStore)
      handleMoveMove(drag, 11, 10, 11, 10, hostStore)
      hostStore.setLayoutInsertIndicator({
        parentId: holderId,
        index: 0,
        x: 0,
        y: 0,
        length: 60,
        direction: 'VERTICAL'
      })
      await settleAll()
      const [copyId] = originals.keys()
      peerStore.graph.reparentNode(note, copyId)
      await settleAll()
      handleMoveUp(drag, hostStore)
      await settleAll()
      expectSameLayerTree(stores, [hostStore.state.currentPageId])
      expect(hostStore.graph.getNode(copyId)).toBeUndefined()
      expect(getNodeOrThrow(hostStore.graph, holderId).childIds.at(-1)).toBe(note)
      expect(hostStore.undo.canUndo).toBe(false)
    },
    { bindGraphEvents: true }
  )
})

describe.each([
  ['the page', null],
  ['a frame', {}],
  ['an auto layout row', { layoutMode: 'HORIZONTAL' }]
] as [string, Partial<SceneNode> | null][])(
  'layers a peer put at different depths of a copy in %s keep their order',
  (_name, holder) => {
    test.each(['cancel', 'undo'])('after %s', async (end) => {
      await withSyncedStores(
        async (stores) => {
          const { hostStore, peerStore } = stores
          const { graph } = hostStore
          const { holderId, card } = await heldCardRoom(stores, holder)
          const before = new Set(graph.getChildren(holderId).map(({ name }) => name))
          hostStore.select([card])
          const { drag, originals } = duplicateAndDrag(10, 10, 10, 10, hostStore)
          handleMoveMove(drag, 250, 30, 250, 30, hostStore)
          await settleAll()
          const [copyId] = originals.keys()
          const peer = peerStore.graph
          const [body] = getNodeOrThrow(peer, copyId).childIds
          const behind = peer.createNode('RECTANGLE', copyId, { name: 'Behind' }).id
          peer.insertChildAt(behind, copyId, 0)
          peer.createNode('RECTANGLE', body, { name: 'Inside' })
          peer.createNode('RECTANGLE', copyId, { name: 'InFront' })
          await settleAll()

          const kept = async () => {
            await settleAll()
            expectSameLayerTree(stores, [hostStore.state.currentPageId])
            expect(graph.getNode(copyId)).toBeUndefined()
            const names = graph.getChildren(holderId).map(({ name }) => name)
            expect(names.filter((name) => !before.has(name))).toEqual([
              'Behind',
              'Inside',
              'InFront'
            ])
          }
          if (end === 'cancel') {
            cancelMove(drag, hostStore)
            await kept()
            return
          }
          handleMoveUp(drag, hostStore)
          for (let round = 0; round < 2; round++) {
            await settleAll()
            hostStore.undoAction()
            await kept()
            hostStore.redoAction()
          }
        },
        { bindGraphEvents: true }
      )
    })
  }
)

describe('cancelling an Alt drag in a fitted container fits it to the layer a peer put into the copy', () => {
  test.each(['GROUP', 'BOOLEAN_OPERATION'] as const)('%s in an auto layout row', async (type) => {
    await withSyncedStores(
      async (stores) => {
        const { hostStore, peerStore } = stores
        const { graph } = hostStore
        const { note, holderId, card } = await heldCardRoom(stores, { layoutMode: 'HORIZONTAL' })
        const [, beside] = getNodeOrThrow(graph, holderId).childIds
        const container = graph.createNode(type, holderId, { width: 60, height: 60 }).id
        graph.insertChildAt(container, holderId, 0)
        graph.reparentNode(card, container)
        hostStore.runLayoutForNode(holderId)
        stores.hostSync.syncAllNodesToYjs()
        await settleAll()

        hostStore.select([card])
        const { drag, originals } = duplicateAndDrag(10, 10, 10, 10, hostStore)
        handleMoveMove(drag, 30, 30, 30, 30, hostStore)
        await settleAll()
        const [copyId] = originals.keys()
        peerStore.graph.reparentNode(note, copyId)
        await settleAll()
        const offset = {
          x: graph.getAbsolutePosition(note).x - graph.getAbsolutePosition(card).x,
          y: graph.getAbsolutePosition(note).y - graph.getAbsolutePosition(card).y
        }
        cancelMove(drag, hostStore)
        await settleAll()

        expectSameLayerTree(stores, [hostStore.state.currentPageId])
        const { width, height } = getNodeOrThrow(graph, note)
        const fitted = { x: 0, width: offset.x + width, height: offset.y + height }
        for (const { graph: shown } of [hostStore, peerStore]) {
          expect(getNodeOrThrow(shown, container).childIds).toEqual([card, note])
          expect(getNodeOrThrow(shown, container)).toMatchObject(fitted)
          expect(getNodeOrThrow(shown, beside).x).toBe(fitted.width)
        }
        expect(hostStore.undo.canUndo).toBe(false)
      },
      { bindGraphEvents: true }
    )
  })
})
