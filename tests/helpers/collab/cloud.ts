import { clearDocument } from 'y-indexeddb'

import { exportFigFile, parseFigFile } from '@open-pencil/core/io/formats/fig'
import { initCodec } from '@open-pencil/kiwi/fig/codec'
import { SceneGraph } from '@open-pencil/scene-graph'

import { openCloudDocumentRoom } from '@/app/cloud/rooms/live'
import { createEditorStore, type EditorStore } from '@/app/editor/session'

import { startTestRelay } from '#tests/helpers/collab/relay-server'

export type Relay = Awaited<ReturnType<typeof startTestRelay>>

type RoomOptions = Parameters<typeof openCloudDocumentRoom>[1]

/** What a test opened, undone in reverse once it ends; `runCleanups` belongs in `afterEach`. */
export const cleanups: (() => Promise<void> | void)[] = []

/** Counts finished tests, so a wait left over from one stops when it ends. */
let finishedTests = 0

/** Undoes what the finished test opened, last first. */
export async function runCleanups() {
  finishedTests++
  for (const cleanup of cleanups.splice(0).reverse()) await cleanup()
}

/**
 * Waits until `condition` holds, checking every 2 ms; the test's own timeout ends the wait, so a
 * busy machine slows the test down instead of failing it.
 */
export async function until(condition: () => boolean): Promise<void> {
  const test = finishedTests
  while (!condition()) {
    if (finishedTests !== test) throw new Error('The test ended before the condition held')
    await new Promise((resolve) => {
      setTimeout(resolve, 2)
    })
  }
}

/** A Cloud relay that stops once the test ends, carrying on from another's `rooms` when given them. */
export async function startRelay(rooms?: Relay['rooms']) {
  const relay = await startTestRelay(rooms)
  cleanups.push(() => relay.close())
  return relay
}

/** The room of a Cloud document at its first epoch. */
export const cloudRoomId = (documentId: string) => `cloud:${documentId}:0`

/**
 * Opens `store`'s Cloud document room through `relay` as a signed-in `name`, editing unless
 * `permission` says otherwise; the caller closes it.
 */
export function joinRoom(
  relay: Relay,
  store: EditorStore,
  {
    documentId,
    name,
    permission = 'edit',
    ...options
  }: Omit<RoomOptions, 'roomId' | 'transport' | 'permission'> & {
    documentId: string
    name: string
    permission?: RoomOptions['permission']
  }
) {
  return openCloudDocumentRoom(store, {
    roomId: cloudRoomId(documentId),
    transport: relay.join(documentId, name, permission, 'user'),
    permission,
    ...options
  })
}

/** The rooms the running test opened, whose copies on this device go once all of them are left. */
const roomsToForget = new Set<string>()

async function forgetOpenedRooms() {
  for (const roomId of roomsToForget) await forgetSavedRoom(roomId)
  roomsToForget.clear()
}

/**
 * Leaves `room` once the test ends, and forgets this device's copy of it, which a later test's
 * tab of the same document would otherwise take for the room's document. The copy goes after every
 * room of the test is left, since deleting it closes the database under a room still open on it.
 */
export function closeAfterTest(room: ReturnType<typeof openCloudDocumentRoom>) {
  // Cleanups run last first, so the one registered first runs after every room's own.
  if (roomsToForget.size === 0) cleanups.unshift(forgetOpenedRooms)
  roomsToForget.add(room.session.roomId)
  cleanups.push(() => {
    room.stop()
    room.session.dispose()
  })
}

/** `joinRoom`, left once the test ends. */
export function openRoom(
  relay: Relay,
  store: EditorStore,
  options: Parameters<typeof joinRoom>[2]
) {
  const room = joinRoom(relay, store, options)
  closeAfterTest(room)
  return room
}

/** Tabs that each opened the same stored file, which gives each its own root. */
export async function openedCopies(count: number) {
  await initCodec()
  const graph = new SceneGraph()
  const page = graph.getPages()[0]
  if (!page) throw new Error('Expected a page')
  graph.createNode('RECTANGLE', page.id, { name: 'Card' })
  const bytes = await exportFigFile(graph)
  const stores = []
  for (let index = 0; index < count; index++) {
    const store = createEditorStore(await parseFigFile(Uint8Array.from(bytes).buffer))
    cleanups.push(() => store.preparationController.dispose())
    stores.push(store)
  }
  return stores
}

/** Two tabs that opened the same stored file. */
export async function openedTwice() {
  const [first, second] = await openedCopies(2)
  if (!first || !second) throw new Error('Expected two tabs')
  return [first, second] as const
}

/** Forgets this device's copy of room `roomId`, as the app keeps it (`src/app/collab/session.ts`). */
function forgetSavedRoom(roomId: string): Promise<void> {
  return clearDocument(`op-room-${roomId}`)
}

/**
 * Forgets this device's copy of document `documentId`'s room, so a test's room starts empty here
 * too, as its relay does.
 */
export function forgetRoomCopy(documentId: string): Promise<void> {
  return forgetSavedRoom(cloudRoomId(documentId))
}
