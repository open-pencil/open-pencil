import { effectScope, onScopeDispose, shallowRef, watch } from 'vue'

import { cloudRoomImages, cloudTicketRelayJoin } from '@open-pencil/cloud/client'
import type { CollaborationReadOnly } from '@open-pencil/cloud/contract'
import { type JoinCollabRoom, RELAY_SERVER_PEER, type RoomImageStore } from '@open-pencil/collab'

import { leaveRoom, openDocumentRoom, roomForStore } from '@/app/collab/rooms'
import type { RoomIdentity, RoomSession } from '@/app/collab/session'
import type { EditorStore } from '@/app/editor/session'
import { storageFetch } from '@/app/integrations/storage/s3/fetch'
import { adoptStoredVersion } from '@/app/storage/sync'
import { allTabs, getTabForStore, getTabsSnapshot, reloadStorageDocumentInTab } from '@/app/tabs'

import { cloudCommentsChanged } from '../comments/followers'
import { isCloudBinding } from '../documents/status'
import { cloudConnection, cloudConnections, type CloudSessionState } from '../sessions/connection'
import { cloudShareTarget } from '../sharing/document'
import { versionsChanged } from '../versions/history'
import { serveRoomAgentTools } from './agent-tools'
import { accountRoomIdentity } from './identity'
import { electCloudSaver, followSaver, roomSavesOf } from './saver'
import { onceOnServer, shareRoomUploads, uploadStoredDocument } from './upload'

/** Each Cloud tab's permission in its room, for the status beside the name. */
export const cloudRoomPermissions = shallowRef<ReadonlyMap<EditorStore, 'edit' | 'view'>>(new Map())
/**
 * Why tabs whose access would let them edit only view their room: the document's owner holds their
 * whole storage allowance, or a newer build opened it to edit. The status beside the name says so
 * and how to get editing back.
 */
export const cloudRoomsReadOnly = shallowRef<ReadonlyMap<EditorStore, CollaborationReadOnly>>(
  new Map()
)
/** Tabs the relay turned away for good, for the status beside the name; they do not rejoin on their own. */
export const cloudRoomsRefused = shallowRef<ReadonlySet<EditorStore>>(new Set())
const starting = new WeakSet<EditorStore>()

function setPermission(store: EditorStore, permission: 'edit' | 'view' | null) {
  const next = new Map(cloudRoomPermissions.value)
  if (permission) next.set(store, permission)
  else next.delete(store)
  cloudRoomPermissions.value = next
}

function setReadOnlyReason(store: EditorStore, reason: CollaborationReadOnly | undefined) {
  const next = new Map(cloudRoomsReadOnly.value)
  if (reason) next.set(store, reason)
  else next.delete(store)
  cloudRoomsReadOnly.value = next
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
    /**
     * Why a tab that could edit only views: its owner holds their whole storage allowance, or a
     * newer build opened the document to edit.
     */
    readOnly?: CollaborationReadOnly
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
    setReadOnlyReason(store, options.readOnly)
    // A viewer sees the room's edits and makes none, as Figma's view-only files do.
    store.setReadOnly(!canEdit)
    if (!canSave) store.state.autosaveEnabled = false
    onScopeDispose(() => {
      setPermission(store, null)
      setReadOnlyReason(store, undefined)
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
      // Only while the room is the tab's: one it left, as by moving to another document, restarts
      // nothing, since the tab's room now may be another document's.
      if (current === false && scope.active) options.onRestored?.()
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
  // A tab that closes, or moves to another document, while this one is on the way stops waiting.
  const closed = new AbortController()
  const moved = () => store.getStorageBinding()?.documentId !== binding.documentId
  const stopWatching = watch([allTabs, () => store.getStorageBinding()], () => {
    if (!getTabForStore(store) || moved()) closed.abort()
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
    // A move meanwhile asked for the room the tab is bound to now, and so did one undone since, as a
    // failed Save to undoes it, which stopped this start; the tab's watch started nothing for it.
    if ((moved() || closed.signal.aborted) && getTabForStore(store)) await startCloudRoom(store)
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
/**
 * The room's saves a restore that failed left queued, by tab and document: the room that recorded
 * them is gone, so a later restore of the same document drops them with whatever room the tab has
 * then.
 */
const undroppedRoomSaves = new WeakMap<EditorStore, Map<string, Set<number>>>()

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
  const autosave = store.state.autosaveEnabled
  try {
    // The room's own saves, which the restore leaves behind; saves made outside it stay. No save
    // starts for the room meanwhile, and one on its way lands first, so the room counts it.
    store.state.autosaveEnabled = false
    await store.whenSavesSettled()
    // A tab moved to another document meanwhile left the room, and its room now is that document's.
    if (store.getStorageBinding() !== binding) return
    // Each document's own: a restore of another document the tab showed meanwhile keeps them.
    const undropped = undroppedRoomSaves.get(store) ?? new Map<string, Set<number>>()
    undroppedRoomSaves.set(store, undropped)
    const made = new Set([...roomSavesOf(store), ...(undropped.get(binding.documentId) ?? [])])
    undropped.set(binding.documentId, made)
    leaveCloudRoom(store)
    // The tab shows what it downloaded: another tab of the document may still write the local copy.
    const restored = await adoptStoredVersion(binding.documentId, made)
    undropped.delete(binding.documentId)
    // A tab moved to another document meanwhile keeps what it shows.
    await reloadStorageDocumentInTab(store, restored, binding)
    // The restore is in the history now; the old room closed before it could say so.
    versionsChanged(store)
    await startCloudRoom(store)
  } catch (error) {
    // The restore could not be shown, and the tab saves on as it did: its saves build on the
    // revision it had, so they wait on the restored one rather than replace it.
    if (store.getStorageBinding() === binding) store.state.autosaveEnabled = autosave
    throw error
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
