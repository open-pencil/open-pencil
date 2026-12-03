import {
  CloudAPIError,
  cloudRoomImages,
  cloudTicketRelayJoin,
  createCloudAPIClient,
  discoverCloud,
  downloadCloudDocument,
  sharedCloudRoomImages,
  type CloudFetch
} from '@open-pencil/cloud/client'
import {
  cloudCommunityURL,
  cloudDocumentURL,
  cloudShareURL,
  parseCloudEmbedPath,
  type CollaborationTicket
} from '@open-pencil/cloud/contract'
import {
  openCollabRoom,
  RELAY_SERVER_PEER,
  type CollabRoom,
  type RoomImageStore
} from '@open-pencil/collab'
import type { Editor } from '@open-pencil/core'
import { showDocument } from '@open-pencil/vue/canvas'
import { nextShownFrame } from '@open-pencil/vue/shared/frame'

import { embedRoomEditor } from './editor'

/**
 * What an embed shows: a document shared by link, one of the community gallery's, or one a
 * connected app's widget shows with a view ticket.
 */
export type EmbedSource =
  | { kind: 'share'; shareId: string; secret: string }
  | { kind: 'community'; documentId: string; versionId: string | null }
  | { kind: 'view'; documentId: string; ticket: string }

/** The document an embed's address names, or null for an address that names none. */
export function readEmbedSource(url: URL): EmbedSource | null {
  const path = parseCloudEmbedPath(url.pathname)
  if (path?.kind === 'share') {
    const secret = url.hash.slice(1)
    return secret ? { kind: 'share', shareId: path.id, secret } : null
  }
  if (path?.kind === 'view') {
    const ticket = url.hash.slice(1)
    return ticket ? { kind: 'view', documentId: path.id, ticket } : null
  }
  if (path?.kind === 'community') {
    return { kind: 'community', documentId: path.id, versionId: url.searchParams.get('version') }
  }
  return null
}

/** The document is not shared with whoever has the link, or not without signing in. */
export class EmbedUnavailableError extends Error {
  constructor(options?: ErrorOptions) {
    super('The embedded document is not available', options)
    this.name = 'EmbedUnavailableError'
  }
}

/** An embed's open document: its name, where the editor opens it, and its room while live. */
export type OpenedEmbed = {
  name: string
  /** The document's own link, which opens it in the editor in a tab of its own. */
  editorURL: string
  close(): void
}

/**
 * An embed never asks with the visitor's account: it shows what anyone with the link may see, so
 * the page around it learns nothing about who is looking and can make no request as them.
 */
const guestFetch: CloudFetch = (input, init) => fetch(input, { ...init, credentials: 'omit' })

/** A link the server won't open: refused, gone, or, as 400, malformed, such as a secret cut short. */
const unavailableStatuses = new Set([400, 401, 403, 404, 410])

async function unlessUnavailable<T>(request: Promise<T>): Promise<T> {
  try {
    return await request
  } catch (error) {
    if (error instanceof CloudAPIError && unavailableStatuses.has(error.status)) {
      throw new EmbedUnavailableError({ cause: error })
    }
    throw error
  }
}

/** Shows the graph in the editor, on its first page, fitted to the frame. */
async function show(editor: Editor, bytes: Uint8Array, name: string, signal: AbortSignal) {
  const file = new File([Uint8Array.from(bytes)], `${name}.fig`, {
    type: 'application/octet-stream'
  })
  await showDocument(editor, file, { name, signal })
}

/** How long an unsaved document's room may take to answer and hand it over before the embed gives up. */
const ROOM_DOCUMENT_TIMEOUT_MS = 20_000

/**
 * Resolves once `ready` holds, checked now and on each event `subscribe` reports, or rejects as
 * unavailable when it does not within the timeout.
 */
function until(
  subscribe: (handler: () => void) => () => void,
  ready: () => boolean,
  { deadline, signal }: { deadline: number; signal: AbortSignal }
): Promise<void> {
  if (ready()) return Promise.resolve()
  return new Promise<void>((resolve, reject) => {
    const done = (error?: Error) => {
      stop()
      clearTimeout(timer)
      signal.removeEventListener('abort', aborted)
      if (error) reject(error)
      else resolve()
    }
    const aborted = () =>
      done(signal.reason instanceof Error ? signal.reason : new Error('Aborted'))
    const stop = subscribe(() => {
      if (ready()) done()
    })
    const timer = setTimeout(
      () => done(new EmbedUnavailableError()),
      Math.max(0, deadline - Date.now())
    )
    signal.addEventListener('abort', aborted, { once: true })
  })
}

/**
 * Shows a document an embed opens from its room alone, as one nobody has saved yet, then fits its
 * first page. Once the relay answers, a room that holds the document hands it over; one that holds
 * none has a new document, which is empty. A relay that never answers leaves the embed unavailable.
 */
async function roomDocument(editor: Editor, room: CollabRoom, signal: AbortSignal) {
  // One budget for both: the relay answering, and the document arriving after it.
  const wait = { deadline: Date.now() + ROOM_DOCUMENT_TIMEOUT_MS, signal }
  let synced = false
  await until(
    (handler) =>
      // The relay's answer, not another viewer's, which may hold no document.
      room.connection.onSynced((peerId) => {
        if (peerId !== RELAY_SERVER_PEER) return
        synced = true
        handler()
      }),
    () => synced,
    wait
  )
  if (room.roomHasDocument()) {
    await until(
      (handler) => room.onChange(handler),
      () => room.hasDocument(),
      wait
    )
  }
  await editor.switchPage(editor.graph.getPages()[0]?.id ?? editor.graph.rootId, { signal })
  await nextShownFrame({ signal })
  editor.zoomToFit()
  // Shown once the fitted page is drawn, not the frame before.
  await nextShownFrame({ signal })
}

/**
 * Keeps a document live while the embed shows it: its room, viewing it with no presence, so
 * editors' changes arrive and nobody sees the embed in the room. `onRestart` hears the document
 * moving to a new room, as after a restore, which the embed opens again.
 */
async function joinRoom(
  editor: Editor,
  ticket: () => Promise<CollaborationTicket>,
  images: RoomImageStore,
  onRestart: () => void,
  holdsDocument = true
): Promise<CollabRoom | null> {
  const first = await ticket()
  if (first.provider !== 'relay' || !first.serverURL) return null
  return openCollabRoom({
    roomId: first.roomId,
    editor: embedRoomEditor(editor),
    joinRoom: cloudTicketRelayJoin(first.serverURL, first, ticket, { onRestored: onRestart }),
    holdsDocument,
    images: { store: images, owner: editor },
    commentsOnServer: true,
    presence: false
  })
}

/** Joins the room when the server has rooms; without one the embed shows the document as opened. */
async function joinIfLive(
  collaboration: boolean,
  join: () => Promise<CollabRoom | null>,
  signal: AbortSignal
): Promise<CollabRoom | null> {
  const room = collaboration
    ? await join().catch((error: unknown) => {
        console.warn('[Embed] Joining the document’s room failed:', error)
        return null
      })
    : null
  if (signal.aborted) room?.dispose()
  signal.throwIfAborted()
  return room
}

/**
 * Opens the document an embed shows in its editor, from the server at `origin`: its latest
 * revision, or the community version asked for, and then, for a shared document, its room.
 */
export async function openEmbed(
  editor: Editor,
  source: EmbedSource,
  { origin, signal, onRestart }: { origin: string; signal: AbortSignal; onRestart: () => void }
): Promise<OpenedEmbed> {
  const discovery = await discoverCloud(origin, { fetch: guestFetch, signal })
  const client = createCloudAPIClient(discovery.apiURL, { fetch: guestFetch, signal })
  if (source.kind === 'community') {
    const { document } = await unlessUnavailable(
      client.getCommunityDocument(source.documentId, source.versionId)
    )
    const name = document.document.name
    await show(editor, await downloadCloudDocument(document, guestFetch, { signal }), name, signal)
    return {
      name,
      editorURL: cloudCommunityURL(origin, source.documentId, source.versionId),
      close: () => undefined
    }
  }
  if (source.kind === 'view') {
    // The ticket stands for the app's account, for this document alone and only to look.
    const viewer = createCloudAPIClient(discovery.apiURL, {
      fetch: guestFetch,
      signal,
      accessToken: source.ticket
    })
    const { documentId } = source
    // A document an app just created has no file until an editor saves it: its room holds it.
    const summary = await unlessUnavailable(viewer.getDocumentSummary(documentId))
    const { name } = summary
    const saved = summary.currentRevisionId !== null
    if (saved) {
      const download = await unlessUnavailable(viewer.getDocument(documentId))
      await show(
        editor,
        await downloadCloudDocument(download, guestFetch, { signal }),
        name,
        signal
      )
    } else {
      editor.state.documentName = name
    }
    const images = cloudRoomImages({
      client: viewer,
      documentId,
      canStore: false,
      objectFetch: guestFetch
    })
    const room = await joinIfLive(
      discovery.capabilities.collaboration,
      () =>
        joinRoom(editor, () => viewer.getCollaborationTicket(documentId), images, onRestart, saved),
      signal
    )
    // Unsaved, the document is in its room alone: no room, or none that hands it over, shows nothing.
    if (!saved) {
      if (!room) throw new EmbedUnavailableError()
      await roomDocument(editor, room, signal).catch((error: unknown) => {
        room.dispose()
        throw error
      })
    }
    return {
      name,
      editorURL: cloudDocumentURL(origin, documentId),
      close: () => room?.dispose()
    }
  }
  const input = { secret: source.secret }
  const { document } = await unlessUnavailable(client.getSharedDocument(source.shareId, input))
  const name = document.document.name
  await show(editor, await downloadCloudDocument(document, guestFetch, { signal }), name, signal)
  const images = sharedCloudRoomImages({
    client,
    shareId: source.shareId,
    share: input,
    objectFetch: guestFetch
  })
  const room = await joinIfLive(
    discovery.capabilities.collaboration,
    () =>
      joinRoom(
        editor,
        () => client.getSharedCollaborationTicket(source.shareId, input),
        images,
        onRestart
      ),
    signal
  )
  return {
    name,
    editorURL: cloudShareURL(origin, source.shareId, source.secret),
    close: () => room?.dispose()
  }
}
