import { isEqual } from 'es-toolkit'
import * as v from 'valibot'
import { onScopeDispose, watch } from 'vue'

import { cloudPresenceSchema } from '@open-pencil/cloud/contract'
import { RELAY_SERVER_PEER } from '@open-pencil/collab'
import { minOf } from '@open-pencil/std/arrays'

import { roomForStore } from '@/app/collab/rooms'
import type { RoomSession } from '@/app/collab/session'
import type { EditorStore } from '@/app/editor/session'
import { createStorageAdapter } from '@/app/integrations/storage'
import { getLocalCanvasStore } from '@/app/storage/local-store'
import {
  dropCanvasSaves,
  kickSyncEngine,
  readRoomSaveConflict,
  readStorageConflict,
  replaceStoredVersion,
  StorageConflictChangedError,
  takeStoredVersion,
  type RoomSaveMark,
  type StorageConflict
} from '@/app/storage/sync'
import { onStorageWorkspaceEvent } from '@/app/storage/workspace/events'

/** Each saving tab's record of the saves it made for its room, while the room is open. */
const roomSaves = new Map<EditorStore, () => ReadonlySet<number>>()

/** The local revisions of the saves `store` made for its room, which the room's edits are in. */
export function roomSavesOf(store: EditorStore): ReadonlySet<number> {
  return new Set(roomSaves.get(store)?.())
}

/**
 * Whether `conflict` is of a save a tab on this device made for document `documentId`'s room, which
 * holds its edits: one its saver replaces with on its own, rather than one to discard.
 */
export function isRoomOwnConflict(documentId: string, conflict: StorageConflict): boolean {
  return [...roomSaves].some(
    ([store, saves]) =>
      store.getStorageBinding()?.documentId === documentId && saves().has(conflict.revision)
  )
}

/** Whether a room that counts `counts` edits holds every edit a save marked `edits` holds. */
function holdsEdits(counts: ReadonlyMap<string, number>, edits: RoomSaveMark['edits']): boolean {
  return Object.entries(edits).every(([client, count]) => (counts.get(client) ?? 0) >= count)
}

/**
 * The editor that saves the room's document: the one with the lowest presence client among
 * signed-in editors, as the relay stamps them. Guests from a link may edit but cannot save.
 * Everyone else sees edits through the room, so nobody's revision conflicts with anyone else's.
 */
export function electCloudSaver(
  presence: ReadonlyMap<number, Record<string, unknown>>,
  self: { clientId: number; canSave: boolean }
): number | null {
  const editors = [...presence]
    .filter(([clientId, state]) => {
      if (clientId === self.clientId) return self.canSave
      const cloud = v.safeParse(cloudPresenceSchema, state.cloud)
      return cloud.success && cloud.output.permission === 'edit' && cloud.output.kind === 'user'
    })
    .map(([clientId]) => clientId)
  return editors.length ? minOf(editors) : null
}

/**
 * The saver's saves build on the server's latest revision: the room already holds every edit in
 * it, whichever revision the tab opened. False when the room is no longer the document's, as a
 * restore that landed meanwhile leaves it: the room saves nothing over the restore.
 */
async function catchUpWithServer(
  store: EditorStore,
  saving: () => boolean,
  roomIsCurrent: () => Promise<boolean>
): Promise<boolean> {
  const binding = store.getStorageBinding()
  if (!binding) return true
  // A save on its way lands first, so the base it leaves is the one read here, and it is the room's.
  await store.whenSavesSettled()
  const before = store.getStorageSaveBase()
  const documents = await createStorageAdapter(binding).listDocuments()
  const current = documents.find((document) => document.id === binding.documentId)
  // So does one started while the server answered: it leaves its own base, which the room records.
  await store.whenSavesSettled()
  // A revision a restore stored is no base for the room's saves; the room is checked after it is
  // listed, since a restore moves the room on as it stores the revision.
  if (!(await roomIsCurrent())) return false
  // A save made meanwhile already builds on the room's edits, and its successors on it.
  if (
    current?.revision &&
    saving() &&
    store.getStorageBinding() === binding &&
    store.getStorageSaveBase() === before
  ) {
    store.setStorageSaveBase({ localRevision: null, remoteRevision: current.revision })
  }
  return true
}

/**
 * Keeps this tab saving only while it is the room's saver, for as long as the current effect
 * scope runs. A tab that stops drops its queued uploads, since the room holds those edits; the
 * saver overwrites a revision it conflicts with, since the room's document already has every edit
 * in it, unless that revision is a restore, which moves the room on instead. The saver saves
 * whatever edits the room holds unsaved, its own or anyone's, and once the server has them tells
 * the room so. Returns whether this tab saves now.
 */
export function followSaver(
  store: EditorStore,
  session: RoomSession,
  canSave: boolean,
  roomIsCurrent: () => Promise<boolean>
): () => boolean {
  let saving: boolean | null = null
  let stopped = false
  onScopeDispose(() => {
    stopped = true
  })
  /** Whether the room is still open: work it started does nothing once it stops. */
  const open = () => !stopped
  const documentId = () => store.getStorageBinding()?.documentId ?? null
  /**
   * The local revisions of the saves this tab made for the room while it saved for it, which hold
   * the room's edits: the saves it settles conflicts of and drops once it stops saving, with those
   * still being written then. Others on this device, such as a save made outside the room, one this
   * tab opened, or one on its way as the tab joined, wait for the person.
   */
  let made = new Set<number>()
  /**
   * The saves of each tenure that ended, while its demotion waits for the saves it asked for to
   * land: one that lands then is still the room's, and is dropped with the last tenure's. A tenure
   * that ends while an earlier one still waits keeps that one's saves the room's too.
   */
  const settling = new Set<Set<number>>()
  roomSaves.set(store, () => new Set([made, ...settling].flatMap((saves) => [...saves])))
  onScopeDispose(() => roomSaves.delete(store))
  // Saves on their way as the tab joins are not the room's, whatever it is elected as: they land
  // before it records any, or starts any for the room.
  let joined = false
  const settledBeforeJoining = (async () => {
    await store.whenSavesSettled()
    joined = true
  })()
  /** Whether this tab saves for the room now: elected, and past the saves on their way as it joined. */
  const savesForRoom = () => joined && saving === true
  // Each save the tab makes in the room, whoever saves for it, names the room and the edits it
  // holds, read once its file is: the tab shows the room's document, so a save the room outlives
  // can then be told from one with edits of its own. A save on its way as the tab joined names none.
  store.setStorageSaveRoom(() =>
    // Only while the tab is in the room, and its edits reach it: one that left it, or that does not
    // know the room's document yet, edits on without the room counting.
    joined && roomForStore(store) === session && session.followsRoomDocument()
      ? { id: session.roomId, edits: Object.fromEntries(session.saves.counts()) }
      : null
  )
  onScopeDispose(() => store.setStorageSaveRoom(null))
  watch(
    () => store.getStorageSaveBase(),
    (base) => {
      // Only a save named as this room's when it was written: one made before the tab's edits
      // reached the room stays the person's, even once they do.
      if (!joined || base?.localRevision == null || base.room?.id !== session.roomId) return
      if (saving === true) made.add(base.localRevision)
      else [...settling].at(-1)?.add(base.localRevision)
    },
    { flush: 'sync' }
  )

  /** Counts the times this tab started or stopped saving, so a decision can tell it still holds. */
  let tenure = 0

  async function decide() {
    const saver = electCloudSaver(session.presence(), { clientId: session.clientId, canSave })
    const next = saver === session.clientId
    if (next === saving) return
    const endsTenure = saving === true
    saving = next
    const decided = ++tenure
    // Still open, and saving for the room as this decision found: no later one took over.
    const current = () => open() && tenure === decided
    if (next && !joined) {
      // Not until then either by autosave, which the tab may have opened with on.
      store.state.autosaveEnabled = false
      await settledBeforeJoining
      if (!current()) return
    }
    store.state.autosaveEnabled = next
    // Edits an earlier saver left without uploading, or made where nobody saved, are this tab's now.
    if (next && session.saves.unsaved()) store.markDocumentChanged()
    if (!next) {
      // The room holds those edits, and its saver uploads them; later saves go in a new set. A save
      // asked for before is still on its way, autosave being off now: it lands, and is dropped too.
      const [id, revisions] = [documentId(), made]
      made = new Set()
      // Only a tenure that ends has saves on their way: a first decision not to save has none.
      if (!endsTenure) return
      settling.add(revisions)
      await store.whenSavesSettled()
      // A room stopped meanwhile leaves them: a restore drops them itself, and a tab moved to
      // another document keeps them for the one it left. They stay the room's until dropped, so a
      // restore while they are, or after a drop that failed, drops them too.
      try {
        if (id && open()) await dropCanvasSaves(id, revisions)
        settling.delete(revisions)
      } catch (error) {
        console.warn('[Cloud room] dropping the room’s saves failed:', error)
      }
      return
    }
    if (!(await roomIsCurrent()) || !current()) return
    // Not reached, the server's revision is unknown, and saves build on the one the tab has.
    const caughtUp = await catchUpWithServer(store, current, roomIsCurrent).catch(() => true)
    // Only a stored document saves without asking where; the room never adds a file prompt.
    if (caughtUp && current() && store.getStorageBinding() && store.hasUnsavedChanges())
      await store.saveFigFile()
  }

  /** Tells the room its edits are saved once this tab's upload of all of them is on the server. */
  async function markUploaded(id: string) {
    const clean = () => open() && savesForRoom() && !store.hasUnsavedChanges()
    if (!clean() || !session.saves.unsaved()) return
    const counts = session.saves.counts()
    const meta = await getLocalCanvasStore().getMeta(id)
    // The server holds the room's edits only once it holds the last save this tab made for the
    // room, whatever the copy holds now, as another window's save that took it after: a copy that
    // took the stored version records an upload too, of no save of the room's, and an earlier save
    // uploaded holds none of the edits a later one added.
    const saved = store.getStorageSaveBase()?.localRevision
    const uploaded = saved != null && meta?.syncedRevision === saved && made.has(saved)
    if (!uploaded || !clean() || !isEqual(counts, session.saves.counts())) return
    session.saves.markSaved(counts)
  }

  /** Replaces the revision a save this tab made for the room conflicts with. */
  async function settleConflict(id: string) {
    if (!savesForRoom()) return
    // Only while this tenure lasts: a tab demoted meanwhile leaves the room's saves to its saver.
    const held = tenure
    const stillSaving = () => open() && savesForRoom() && tenure === held
    const conflict = await readStorageConflict(id)
    if (!stillSaving() || !conflict || !made.has(conflict.revision)) return
    if (!(await roomIsCurrent()) || !stillSaving() || !made.has(conflict.revision)) return
    try {
      await replaceStoredVersion(id, conflict)
    } catch (error) {
      // Resolved, or another save conflicts now, which the next event says.
      if (error instanceof StorageConflictChangedError) return
      throw error
    }
    await kickSyncEngine()
  }

  /**
   * Takes the stored version over a conflicting save made in this room by a tab whose room has
   * since stopped, whether or not that tab saved for the room, as one closed with its save still queued, once the room counts every edit the
   * save holds: the room has them all, and its saver stores them on the newer revision. A save a
   * tab open in the room made is that tab's to settle; one whose edits the room lacks, or made in
   * another room, as before a restore, waits for the person.
   */
  async function settleRoomHeldSave(id: string) {
    const found = await readRoomSaveConflict(id)
    if (!open() || !found || found.room.id !== session.roomId) return
    if (isRoomOwnConflict(id, found.conflict)) return
    if (!holdsEdits(session.saves.counts(), found.room.edits)) return
    if (!(await roomIsCurrent()) || !open()) return
    try {
      await takeStoredVersion(id, found.conflict)
    } catch (error) {
      // Resolved, or another save conflicts now, which the next event says.
      if (error instanceof StorageConflictChangedError) return
      throw error
    }
    await kickSyncEngine()
  }

  watch(session.peers, () => void decide(), { immediate: true })
  // Once the relay has given the tab the room as it stands, the room's counts are its own.
  onScopeDispose(
    session.onSynced((peerId) => {
      const id = documentId()
      if (peerId === RELAY_SERVER_PEER && id) void settleRoomHeldSave(id)
    })
  )
  // Edits in a tab that does not save are kept by the room and uploaded by the saver, so the
  // tab neither calls them unsaved nor asks about them on closing.
  watch(
    () => store.hasUnsavedChanges(),
    (dirty) => {
      if (dirty && saving === false) store.markDocumentSaved()
      const id = documentId()
      if (!dirty && id) void markUploaded(id)
    }
  )
  // What the tab takes from the room is no edit of its own; the room says what is unsaved. It
  // says so after the task, once a tab that seeded the room has called its document saved.
  onScopeDispose(
    session.saves.onChange(() =>
      queueMicrotask(() => {
        if (open() && savesForRoom() && session.saves.unsaved()) {
          store.markDocumentChanged()
        }
      })
    )
  )
  onScopeDispose(
    onStorageWorkspaceEvent((event) => {
      const id = documentId()
      if (!id || event.documentId !== id) return
      void settleConflict(id)
      void settleRoomHeldSave(id)
      void markUploaded(id)
    })
  )
  return savesForRoom
}
