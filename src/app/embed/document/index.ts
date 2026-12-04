import {
  cloudRoomImages,
  createCloudAPIClient,
  discoverCloud,
  downloadCloudDocument,
  sharedCloudRoomImages,
  type CloudAPIClient
} from '@open-pencil/cloud/client'
import { cloudCommunityURL, cloudShareURL, type CloudDiscovery } from '@open-pencil/cloud/contract'
import type { CollabRoom } from '@open-pencil/collab'
import type { Editor } from '@open-pencil/core'
import { showDocument } from '@open-pencil/vue/canvas'

import { guestFetch, unlessUnavailable } from './requests'
import { followRoom, openFromRoom } from './room'
import type { EmbedSource } from './source'

export { EmbedUnavailableError, readEmbedSource, type EmbedSource } from './source'

/** An embed's open document: its name, where the editor opens it, and its room while live. */
export type OpenedEmbed = {
  name: string
  /**
   * The document's own link, which opens it in the editor in a tab of its own; null where the page
   * around the embed offers it instead, as an app's widget does.
   */
  editorURL: string | null
  close(): void
}

/** What every kind of embed opens its document with. */
type EmbedContext = {
  editor: Editor
  origin: string
  discovery: CloudDiscovery
  client: CloudAPIClient
  signal: AbortSignal
  onRestart: () => void
}

/** Shows a downloaded `.fig` in the editor, on its first page, fitted to the frame. */
async function show(
  { editor, signal }: EmbedContext,
  download: Parameters<typeof downloadCloudDocument>[0]
) {
  const name = download.document.name
  const bytes = await downloadCloudDocument(download, guestFetch, { signal })
  const file = new File([Uint8Array.from(bytes)], `${name}.fig`, {
    type: 'application/octet-stream'
  })
  await showDocument(editor, file, { name, signal })
  return name
}

const roomOptions = (context: EmbedContext) => ({
  collaboration: context.discovery.capabilities.collaboration,
  signal: context.signal,
  onRestart: context.onRestart
})

/** A community gallery document, or the version of it asked for; it has no room to follow. */
async function openCommunity(
  context: EmbedContext,
  source: Extract<EmbedSource, { kind: 'community' }>
): Promise<OpenedEmbed> {
  const { document } = await unlessUnavailable(
    context.client.getCommunityDocument(source.documentId, source.versionId)
  )
  return {
    name: await show(context, document),
    editorURL: cloudCommunityURL(context.origin, source.documentId, source.versionId),
    close: () => undefined
  }
}

/** A document shared by link: its latest revision, then its room. */
async function openShared(
  context: EmbedContext,
  source: Extract<EmbedSource, { kind: 'share' }>
): Promise<OpenedEmbed> {
  const { client } = context
  const share = { secret: source.secret }
  const { document } = await unlessUnavailable(client.getSharedDocument(source.shareId, share))
  const name = await show(context, document)
  const room = await followRoom(
    context.editor,
    {
      ticket: () => client.getSharedCollaborationTicket(source.shareId, share),
      images: sharedCloudRoomImages({
        client,
        shareId: source.shareId,
        share,
        objectFetch: guestFetch
      })
    },
    roomOptions(context)
  )
  return {
    name,
    editorURL: cloudShareURL(context.origin, source.shareId, source.secret),
    close: () => room?.dispose()
  }
}

/**
 * A document a connected app's widget shows. The ticket stands for the app's account, for this
 * document alone and only to look. A document the app just created has no file until an editor
 * saves it, so it opens from its room.
 */
async function openViewed(
  context: EmbedContext,
  source: Extract<EmbedSource, { kind: 'view' }>
): Promise<OpenedEmbed> {
  const viewer = createCloudAPIClient(context.discovery.apiURL, {
    fetch: guestFetch,
    signal: context.signal,
    accessToken: source.ticket
  })
  const { documentId } = source
  const summary = await unlessUnavailable(viewer.getDocumentSummary(documentId))
  const access = {
    ticket: () => viewer.getCollaborationTicket(documentId),
    images: cloudRoomImages({
      client: viewer,
      documentId,
      canStore: false,
      objectFetch: guestFetch
    })
  }
  let room: CollabRoom | null
  if (summary.currentRevisionId === null) {
    context.editor.state.documentName = summary.name
    room = await openFromRoom(context.editor, access, roomOptions(context))
  } else {
    await show(context, await unlessUnavailable(viewer.getDocument(documentId)))
    room = await followRoom(context.editor, access, roomOptions(context))
  }
  return {
    name: summary.name,
    // The widget around it opens the document through its app, where a plain link may not open.
    editorURL: null,
    close: () => room?.dispose()
  }
}

/** Opens the document an embed shows in its editor, from the server at `origin`. */
export async function openEmbed(
  editor: Editor,
  source: EmbedSource,
  { origin, signal, onRestart }: { origin: string; signal: AbortSignal; onRestart: () => void }
): Promise<OpenedEmbed> {
  const discovery = await discoverCloud(origin, { fetch: guestFetch, signal })
  const client = createCloudAPIClient(discovery.apiURL, { fetch: guestFetch, signal })
  const context = { editor, origin, discovery, client, signal, onRestart }
  if (source.kind === 'community') return openCommunity(context, source)
  if (source.kind === 'share') return openShared(context, source)
  return openViewed(context, source)
}
