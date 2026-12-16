import { isEqual } from 'es-toolkit'
import * as v from 'valibot'
import { effectScope, onScopeDispose, shallowRef, watch } from 'vue'

import { cloudRoomImages, cloudTicketRelayJoin } from '@open-pencil/cloud/client'
import { cloudPresenceSchema } from '@open-pencil/cloud/contract'
import { type JoinCollabRoom, RELAY_SERVER_PEER, type RoomImageStore } from '@open-pencil/collab'
import { minOf } from '@open-pencil/std/arrays'

import { leaveRoom, openDocumentRoom, roomForStore } from '@/app/collab/rooms'
import type { RoomIdentity, RoomSession } from '@/app/collab/session'
import type { EditorStore } from '@/app/editor/session'
import { createStorageAdapter } from '@/app/integrations/storage'
import { storageFetch } from '@/app/integrations/storage/s3/fetch'
import { getLocalCanvasStore } from '@/app/storage/local-store'
import {
  adoptStoredVersion,
  dropCanvasSaves,
  kickSyncEngine,
  readStorageConflict,
  replaceStoredVersion,
  StorageConflictChangedError
} from '@/app/storage/sync'
import { onStorageWorkspaceEvent } from '@/app/storage/workspace/events'
import { allTabs, getTabForStore, getTabsSnapshot, reloadStorageDocumentInTab } from '@/app/tabs'

import { cloudCommentsChanged } from '../comments/followers'
import { isCloudBinding } from '../documents/status'
import { cloudConnection, cloudConnections, type CloudSessionState } from '../sessions/connection'
import { cloudShareTarget } from '../sharing/document'
import { versionsChanged } from '../versions/history'
import { serveRoomAgentTools } from './agent-tools'
import { accountRoomIdentity } from './identity'
import { onceOnServer, shareRoomUploads, uploadStoredDocument } from './upload'

/** Each Cloud tab's permission in its room, for the status beside the name. */
export const cloudRoomPermissions = shallowRef<ReadonlyMap<EditorStore, 'edit' | 'view'>>(new Map())
/**
 * Tabs that view their room only because the document's owner holds their whole storage
 * allowance, for the status beside the name to say so and how to get editing back.
 */
export const cloudRoomsAtStorageLimit = shallowRef<ReadonlySet<EditorStore>>(new Set())
/** Tabs the relay turned away for good, for the status beside the name; they do not rejoin on their own. */
export const cloudRoomsRefused = shallowRef<ReadonlySet<EditorStore>>(new Set())
const starting = new WeakSet<EditorStore>()

function setPermission(store: EditorStore, permission: 'edit' | 'view' | null) {
  const next = new Map(cloudRoomPermissions.value)
  if (permission) next.set(store, permission)
  else next.delete(store)
  cloudRoomPermissions.value = next
}

function setAtStorageLimit(store: EditorStore, atLimit: boolean) {
  const next = new Set(cloudRoomsAtStorageLimit.value)
  if (atLimit) next.add(store)
  else next.delete(store)
  cloudRoomsAtStorageLimit.value = next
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
 * it, whichever revision the tab opened.
 */
async function catchUpWithServer(store: EditorStore): Promise<void> {
  const binding = store.getStorageBinding()
  if (!binding) return
  const before = store.getStorageSaveBase()
  const documents = await createStorageAdapter(binding).listDocuments()
  const current = documents.find((document) => document.id === binding.documentId)
  // A save made meanwhile already builds on the room's edits, and its successors on it.
  if (
    current?.revision &&
    store.getStorageBinding() === binding &&
    store.getStorageSaveBase() === before
  ) {
    store.setStorageSaveBase({ localRevision: null, remoteRevision: current.revision })
  }
}

/**
 * Keeps this tab saving only while it is the room's saver, for as long as the current effect
 * scope runs. A tab that stops drops its queued uploads, since the room holds those edits; the
 * saver overwrites a revision it conflicts with, since the room's document already has every edit
 * in it, unless that revision is a restore, which moves the room on instead. The saver saves
 * whatever edits the room holds unsaved, its own or anyone's, and once the server has them tells
 * the room so. Returns whether this tab saves now.
 */
function followSaver(
  store: EditorStore,
  session: RoomSession,
  canSave: boolean,
  roomIsCurrent: () => Promise<boolean>
): () => boolean {
  let saving: boolean | null = null
  const documentId = () => store.getStorageBinding()?.documentId ?? null
  /**
   * The local revisions of the saves this tab made for the room while it saved for it, which hold
   * the room's edits: the saves it settles conflicts of and drops once it stops saving. Others on
   * this device, such as a save made outside the room or one this tab opened, wait for the person.
   */
  let made = new Set<number>()
  watch(
    () => store.getStorageSaveBase(),
    (base) => {
      if (saving === true && base?.localRevision != null) made.add(base.localRevision)
    },
    { flush: 'sync' }
  )

  async function decide() {
    const saver = electCloudSaver(session.presence(), { clientId: session.clientId, canSave })
    const next = saver === session.clientId
    if (next === saving) return
    saving = next
    store.state.autosaveEnabled = next
    // Edits an earlier saver left without uploading, or made where nobody saved, are this tab's now.
    if (next && session.saves.unsaved()) store.markDocumentChanged()
    if (!next) {
      // The room holds those edits, and its saver uploads them; later saves go in a new set.
      const [id, revisions] = [documentId(), made]
      made = new Set()
      if (id) await dropCanvasSaves(id, revisions)
      return
    }
    if (!(await roomIsCurrent())) return
    await catchUpWithServer(store).catch(() => undefined)
    // Only a stored document saves without asking where; the room never adds a file prompt.
    if (store.getStorageBinding() && store.hasUnsavedChanges()) await store.saveFigFile()
  }

  /** Tells the room its edits are saved once this tab's upload of all of them is on the server. */
  async function markUploaded(id: string) {
    const clean = () => saving === true && !store.hasUnsavedChanges()
    if (!clean() || !session.saves.unsaved()) return
    const counts = session.saves.counts()
    const meta = await getLocalCanvasStore().getMeta(id)
    // An edit that arrived meanwhile is in a later save, and so is not saved yet.
    if (meta?.syncStatus !== 'synced' || !clean() || !isEqual(counts, session.saves.counts()))
      return
    session.saves.markSaved(counts)
  }

  /** Replaces the revision a save this tab made for the room conflicts with. */
  async function settleConflict(id: string) {
    if (!saving) return
    const conflict = await readStorageConflict(id)
    if (!conflict || !made.has(conflict.revision) || !(await roomIsCurrent())) return
    try {
      await replaceStoredVersion(id, conflict)
    } catch (error) {
      // Resolved, or another save conflicts now, which the next event says.
      if (error instanceof StorageConflictChangedError) return
      throw error
    }
    await kickSyncEngine()
  }

  watch(session.peers, () => void decide(), { immediate: true })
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
        if (saving === true && session.saves.unsaved()) store.markDocumentChanged()
      })
    )
  )
  onScopeDispose(
    onStorageWorkspaceEvent((event) => {
      const id = documentId()
      if (!id || event.documentId !== id) return
      void settleConflict(id)
      void markUploaded(id)
    })
  )
  return () => saving === true
}

/**
 * Says the room keeps the tab's edits while the relay is in it: the relay logs each edit it
 * forwards, so the tab saves only checkpoints and closes without asking. It is in once it answers
 * the tab's state, which it does on every connection, and out once it leaves.
 */
function followRelay(store: EditorStore, session: RoomSession) {
  const relayOnly = (handler: () => void) => (peerId: string) => {
    if (peerId === RELAY_SERVER_PEER) handler()
  }
  onScopeDispose(
    session.onSynced(
      relayOnly(() => {
        store.state.roomKeepsEdits = true
      })
    )
  )
  onScopeDispose(
    session.onPeerLeave(
      relayOnly(() => {
        store.state.roomKeepsEdits = false
      })
    )
  )
  onScopeDispose(() => {
    store.state.roomKeepsEdits = false
  })
}

/**
 * Takes the tab out of its document's room once the tab is bound to another document, as keeping
 * both, saving to a file, or saving elsewhere binds it, before anything is saved there; the tab
 * keeps the document it shows. A room a tab joined unbound, as a link's, follows no binding.
 */
function leaveWhenMoved(store: EditorStore, stop: () => void): void {
  const roomDocument = store.getStorageBinding()?.documentId
  if (!roomDocument) return
  watch(
    () => store.getStorageBinding(),
    (binding) => {
      if (binding?.documentId === roomDocument) return
      stop()
      leaveCloudRoom(store)
    },
    { flush: 'sync' }
  )
}

/**
 * Puts a stored document's tab into its room: an empty room takes this tab's document once the
 * relay has answered, one editor saves for everyone, and a viewer never saves.
 */
export function openCloudDocumentRoom(
  store: EditorStore,
  options: {
    roomId: string
    transport: JoinCollabRoom
    permission: 'edit' | 'view'
    /** Why a tab that could edit only views: its owner holds their whole storage allowance. */
    readOnly?: 'storage-limit'
    /** A guest from a link edits but has no account to save with. */
    guest?: boolean
    /**
     * Whether the document is still in this room; false once it was restored to a version, when
     * the room is left for `onRestored` to move the tab on.
     */
    roomIsCurrent?: () => Promise<boolean>
    onRestored?: () => void
    /** How the saver gets the document onto the server; the tab's own upload unless a test stands in. */
    uploadNow?: () => Promise<boolean>
    /** Who the tab is in the room; the device's own identity unless an account names it. */
    identity?: RoomIdentity
    /** Where the room keeps its images: the document's workspace, so the room names them. */
    images?: RoomImageStore
  }
) {
  const canEdit = options.permission === 'edit'
  const canSave = canEdit && !options.guest
  const session = openDocumentRoom(
    store,
    options.roomId,
    options.transport,
    options.identity,
    options.images
  )
  // Everything the room follows lives in one scope, so stopping it leaves nothing behind.
  const scope = effectScope(true)
  const uploads = scope.run(() => {
    setPermission(store, options.permission)
    setAtStorageLimit(store, options.readOnly === 'storage-limit')
    // A viewer sees the room's edits and makes none, as Figma's view-only files do.
    store.setReadOnly(!canEdit)
    if (!canSave) store.state.autosaveEnabled = false
    onScopeDispose(() => {
      setPermission(store, null)
      setAtStorageLimit(store, false)
      store.setReadOnly(false)
    })
    leaveWhenMoved(store, () => scope.stop())
    followRelay(store, session)
    // Someone named, renamed, or saved a checkpoint anywhere: an open history loads it again.
    onScopeDispose(session.onVersionsChanged(() => versionsChanged(store)))
    // Someone changed a comment thread: the tab fetches it from the server, which keeps them.
    onScopeDispose(session.onCommentsChanged((threadId) => cloudCommentsChanged(store, threadId)))
    const stopSynced = session.onSynced((peerId) => {
      if (peerId !== RELAY_SERVER_PEER) return
      stopSynced()
      if (!canEdit || session.roomHasDocument()) return
      session.shareDocument()
      // The tab's document is the stored revision unless it was edited first.
      if (!store.hasUnsavedChanges()) session.saves.markSaved(session.saves.counts())
    })
    onScopeDispose(stopSynced)
    // Unsure whether the document moved on, the saver waits rather than overwrite a restore.
    const saving = followSaver(store, session, canSave, async () => {
      const current = options.roomIsCurrent ? await options.roomIsCurrent().catch(() => null) : true
      if (current === false) options.onRestored?.()
      return current === true
    })
    const shared = shareRoomUploads(session.upload, {
      saving,
      saverPeer: () => {
        const elected = electCloudSaver(session.presence(), { clientId: session.clientId, canSave })
        return elected === null || elected === session.clientId
          ? null
          : (session.peerForClient(elected) ?? null)
      },
      upload: options.uploadNow ?? (() => uploadStoredDocument(store))
    })
    onScopeDispose(() => shared.stop())
    // Apps the person connected run design tools through a tab where they edit, signed in.
    if (canSave) {
      const tools = serveRoomAgentTools(session.agentTools, {
        store: () => store,
        onPeerJoin: (handler) => session.onPeerJoin(handler)
      })
      onScopeDispose(() => tools.stop())
    }
    return shared
  })
  if (!uploads) throw new Error('The room could not start')
  return {
    session,
    /** Whether the server now holds the room's document with every edit this tab has seen. */
    upload: uploads.upload,
    stop: () => scope.stop()
  }
}

type LiveRoom = Pick<ReturnType<typeof openCloudDocumentRoom>, 'stop' | 'upload'>

/**
 * Each tab's live Cloud room, stopped when the tab closes or the room starts over, with the
 * watcher that notices the tab closing, which leaving the room stops as well.
 */
const liveRooms = new Map<EditorStore, { room: LiveRoom; stopWatching: () => void }>()
/** The server and account each tab joined its room as, so a change of account joins again. */
const joinedAs = new WeakMap<EditorStore, { serverId: string; accountId: string | null }>()

/** Each refused tab's watch for its closing, which forgets the refusal with the tab. */
const refusalWatches = new Map<EditorStore, () => void>()

function setRefused(store: EditorStore, refused: boolean) {
  refusalWatches.get(store)?.()
  refusalWatches.delete(store)
  const next = new Set(cloudRoomsRefused.value)
  if (refused) {
    next.add(store)
    refusalWatches.set(
      store,
      watch(allTabs, () => {
        if (!getTabForStore(store)) setRefused(store, false)
      })
    )
  } else next.delete(store)
  cloudRoomsRefused.value = next
}

/**
 * The relay turned the tab away for good, so it leaves the room and nothing waits on it. A viewer
 * stays read-only. An editor that can save takes its saving back: a tab that was not the room's
 * saver had its edits counted as saved by the room, so it uploads the document as it stands, and
 * a newer save from someone else comes back as a conflict to resolve rather than being lost.
 */
export function leaveRefusedRoom(
  store: EditorStore,
  room: { permission: 'edit' | 'view'; canSave: boolean }
): void {
  setRefused(store, true)
  leaveCloudRoom(store)
  if (room.permission === 'view') {
    store.setReadOnly(true)
    return
  }
  if (!room.canSave || !store.getStorageBinding()) return
  store.state.autosaveEnabled = true
  void store.saveFigFile().catch(() => undefined)
}

/**
 * Joins a refused tab's room again, showing the document as the server holds it. A rejoin that
 * fails, or ends without a room, leaves the tab refused, so it can try again.
 */
export async function rejoinRefusedRoom(store: EditorStore): Promise<void> {
  setRefused(store, false)
  try {
    await restartCloudRoom(store)
  } finally {
    if (!roomForStore(store) && getTabForStore(store)) setRefused(store, true)
  }
}

/** Leaves the room's saving and status behind once its tab closes. */
export function stopWithTab(store: EditorStore, room: LiveRoom): void {
  liveRooms.get(store)?.stopWatching()
  const stopWatching = watch(allTabs, () => {
    if (roomForStore(store)) return
    if (liveRooms.get(store)?.room === room) {
      liveRooms.delete(store)
      room.stop()
    }
    stopWatching()
  })
  liveRooms.set(store, { room, stopWatching })
}

/**
 * Joins a Cloud document's room on its server's relay, when the server runs one. Edits reach
 * everyone in the room as they happen; an empty room takes this tab's document once the relay
 * has answered; a viewer's tab is read-only.
 */
export async function startCloudRoom(store: EditorStore): Promise<void> {
  const binding = store.getStorageBinding()
  if (
    !binding ||
    !isCloudBinding(binding) ||
    roomForStore(store) ||
    starting.has(store) ||
    cloudRoomsRefused.value.has(store)
  ) {
    return
  }
  const target = cloudShareTarget(binding)
  if (!target?.discovery.capabilities.collaboration) return
  starting.add(store)
  // A tab that closes while its document is on the way stops waiting for it.
  const closed = new AbortController()
  const stopWatching = watch(allTabs, () => {
    if (!getTabForStore(store)) closed.abort()
  })
  try {
    // A new document's room opens once its first upload has created it on the server.
    const first = await onceOnServer(
      binding.documentId,
      () => target.client.getCollaborationTicket(binding.documentId),
      closed.signal
    )
    // The document may have moved, or its tab closed, while the ticket was on its way.
    const current = store.getStorageBinding() === binding && getTabForStore(store)
    if (first.provider !== 'relay' || !first.serverURL || !current) return
    const nextTicket = () => target.client.getCollaborationTicket(binding.documentId)
    const restart = () => void restartCloudRoom(store)
    const account = cloudConnection(target.server.id).account
    joinedAs.set(store, { serverId: target.server.id, accountId: account?.id ?? null })
    const room = openCloudDocumentRoom(store, {
      // The account as the connection knows it now, so a new name reaches the room.
      identity: account
        ? accountRoomIdentity(() => cloudConnection(target.server.id).account ?? account)
        : undefined,
      roomId: first.roomId,
      transport: cloudTicketRelayJoin(first.serverURL, first, nextTicket, {
        onRestored: restart,
        onRefused: () => leaveRefusedRoom(store, { permission: first.permission, canSave: true })
      }),
      permission: first.permission,
      readOnly: first.readOnly,
      images: cloudRoomImages({
        client: target.client,
        documentId: binding.documentId,
        canStore: first.permission === 'edit',
        objectFetch: storageFetch
      }),
      roomIsCurrent: async () => (await nextTicket()).roomId === first.roomId,
      onRestored: restart
    })
    stopWithTab(store, room)
  } finally {
    stopWatching()
    starting.delete(store)
  }
}

/**
 * Gets the document of `store` onto its server as the tab shows it: through the room's saver
 * while the tab is in a room, or by uploading it itself. Whether it got there.
 */
export function uploadCloudDocument(store: EditorStore): Promise<boolean> {
  return liveRooms.get(store)?.room.upload() ?? uploadStoredDocument(store)
}

const restarting = new WeakSet<EditorStore>()

/** Takes the tab out of its room, leaving the document it shows as it is. */
export function leaveCloudRoom(store: EditorStore): void {
  const live = liveRooms.get(store)
  live?.stopWatching()
  live?.room.stop()
  liveRooms.delete(store)
  joinedAs.delete(store)
  const session = roomForStore(store)
  if (session) leaveRoom(session)
}

/**
 * Joins the room again as whoever is signed in now, after signing in as another account or out.
 * The relay knows a peer by the account on its ticket, so the old connection cannot carry on.
 */
async function rejoinCloudRoom(store: EditorStore): Promise<void> {
  if (restarting.has(store)) return
  restarting.add(store)
  try {
    leaveCloudRoom(store)
    await startCloudRoom(store)
  } finally {
    restarting.delete(store)
  }
}

/**
 * Sessions that ended for good, unlike a check in progress or a server out of reach for now; one
 * whose terms changed ends until they are accepted, and its rooms with it.
 */
const ENDED: ReadonlySet<CloudSessionState> = new Set([
  'signed-out',
  'expired',
  'closed',
  'two-step',
  'terms'
])

/**
 * Whether the tab's room was joined as someone the server no longer has signed in here: a session
 * that ended, which can keep its account, or another account or none, as signing out leaves. A
 * check in progress or an outage keeps the account, so it changes nothing.
 */
function accountChanged(store: EditorStore): boolean {
  const joined = joinedAs.get(store)
  if (!joined) return false
  const connection = cloudConnection(joined.serverId)
  if (ENDED.has(connection.state)) return true
  return (connection.account?.id ?? null) !== joined.accountId
}

/**
 * Moves a tab to its document's new room after the document was restored to a version: the old
 * room's edits are left behind, the tab shows the restored document, and it joins again.
 */
export async function restartCloudRoom(store: EditorStore): Promise<void> {
  const binding = store.getStorageBinding()
  if (!binding || restarting.has(store)) return
  restarting.add(store)
  try {
    leaveCloudRoom(store)
    // The tab shows what it downloaded: another tab of the document may still write the local copy.
    await reloadStorageDocumentInTab(store, await adoptStoredVersion(binding.documentId), binding)
    // The restore is in the history now; the old room closed before it could say so.
    versionsChanged(store)
    await startCloudRoom(store)
  } finally {
    restarting.delete(store)
  }
}

/** Starts the room of every open Cloud document, as tabs open and documents move to Cloud. */
export function watchCloudRooms(): () => void {
  return watch(
    () => {
      // Tabs, their bindings, and sign-ins are reactive; the snapshot carries the stores.
      void allTabs.value
      void cloudConnections.value
      return getTabsSnapshot().map((tab) => [tab.store, tab.store.getStorageBinding()] as const)
    },
    (entries) => {
      for (const [store] of entries) {
        const joining = accountChanged(store) ? rejoinCloudRoom(store) : startCloudRoom(store)
        void joining.catch(() => undefined)
      }
    },
    { immediate: true }
  )
}
