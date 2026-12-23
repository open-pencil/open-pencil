import {
  RELAY_DOCUMENT_PARAM,
  type CollaborationPrincipal,
  type CollaborationReadOnly,
  type CollaborationTicket,
  type CollaborationTicketRequest,
  type DocumentPermission,
  type ResolveDocumentShareInput
} from '#cloud/contract'
import type { CloudActor } from '#cloud/server/auth'
import type { CloudDatabase } from '#cloud/server/db'
import { DocumentNotFoundError } from '#cloud/server/documents'
import { resolveDocumentAccess } from '#cloud/server/documents/access'
import { CLOUD_FEATURE_KEYS } from '#cloud/server/policy/keys'
import type { CloudPolicy } from '#cloud/server/policy/policy'
import { storageLimitReached } from '#cloud/server/policy/storage'
import { workspacePolicyContext } from '#cloud/server/policy/workspace'
import type { DocumentSharingService } from '#cloud/server/sharing'
import { scopesAllow } from '#cloud/server/tokens'
import { base64url, SignJWT } from 'jose'
import type { Kysely } from 'kysely'
import { withQuery } from 'ufo'

import { TREE_FORMAT } from '@open-pencil/collab'

const TICKET_LIFETIME_SECONDS = 5 * 60

async function derivedRoomKey(authSecret: string, documentId: string, roomEpoch: number) {
  const inputBytes = new TextEncoder().encode(`${authSecret}:room:${documentId}:${roomEpoch}`)
  const key = await crypto.subtle.importKey('raw', inputBytes, 'HKDF', false, ['deriveBits'])
  const bits = await crypto.subtle.deriveBits(
    {
      name: 'HKDF',
      hash: 'SHA-256',
      salt: new TextEncoder().encode(`openpencil-cloud:${documentId}`),
      info: new TextEncoder().encode(`collaboration-room:${roomEpoch}`)
    },
    key,
    256
  )
  return base64url.encode(new Uint8Array(bits))
}

export type CollaborationTicketClaims = {
  authSecret: string
  documentId: string
  principal: CollaborationPrincipal
  permission: DocumentPermission
  /** Why a peer who could edit only views, which the editor explains; never part of the token. */
  readOnly?: CollaborationReadOnly
  roomEpoch: number
  /**
   * The collaboration format the editor's build records the document in, which the relay holds
   * editors in its room to; signed into the token only.
   */
  treeFormat?: number
  /**
   * The relay that enforces writes; without one the ticket is for peer-to-peer rooms. The ticket's
   * URL names the document, so a runtime can route the socket to where the room lives.
   */
  relayURL?: string
}

/** Signs a ticket for a document's collaboration room once access has been decided. */
export async function signCollaborationTicket({
  authSecret,
  documentId,
  principal,
  permission,
  readOnly,
  roomEpoch,
  treeFormat = 0,
  relayURL
}: CollaborationTicketClaims): Promise<CollaborationTicket> {
  const issuedAt = Math.floor(Date.now() / 1000)
  const expiresAtSeconds = issuedAt + TICKET_LIFETIME_SECONDS
  const roomId = `cloud:${documentId}:${roomEpoch}`
  const roomKey = await derivedRoomKey(authSecret, documentId, roomEpoch)
  const claims = {
    documentId,
    roomId,
    principal,
    permission,
    roomEpoch,
    serverEnforcedWrites: Boolean(relayURL)
  }
  const token = await new SignJWT({ ...claims, treeFormat })
    .setProtectedHeader({ alg: 'HS256', typ: 'JWT' })
    .setIssuedAt(issuedAt)
    .setExpirationTime(expiresAtSeconds)
    .setSubject(principal.kind === 'user' ? principal.userId : principal.guestId)
    .sign(new TextEncoder().encode(authSecret))
  const ticket = {
    token,
    provider: 'trystero' as const,
    ...(readOnly && { readOnly }),
    ...claims,
    roomKey,
    expiresAt: new Date(expiresAtSeconds * 1000).toISOString(),
    relayHeartbeat: false
  }
  if (!relayURL) return ticket
  // This deployment's relay answers the heartbeat, which editors then use to notice a lost socket.
  return {
    ...ticket,
    provider: 'relay' as const,
    serverURL: withQuery(relayURL, { [RELAY_DOCUMENT_PARAM]: documentId }),
    relayHeartbeat: true
  }
}

export type CollaborationTicketServiceOptions = {
  database: Kysely<CloudDatabase>
  sharing: DocumentSharingService
  authSecret: string
  relayURL?: string
  policy?: CloudPolicy
  deploymentMode?: 'official' | 'self-hosted'
}

/** A document's room as a ticket request found it. */
type TicketRoom = { id: string; collaborationEpoch: number; collaborationFormat: number }

/** The document moved to its next room while a ticket for the one before was being decided. */
class RoomReplacedError extends Error {
  override name = 'RoomReplacedError'
}

/**
 * Decides a ticket again when the document moved to its next room meanwhile: a restore replaced
 * what the room held, or someone lost access, perhaps whoever is asking.
 */
async function inCurrentRoom(
  issue: () => Promise<CollaborationTicket>
): Promise<CollaborationTicket> {
  for (;;) {
    try {
      return await issue()
    } catch (error) {
      if (!(error instanceof RoomReplacedError)) throw error
    }
  }
}

export function createCollaborationTicketService({
  database,
  sharing,
  authSecret,
  relayURL,
  policy,
  deploymentMode = 'self-hosted'
}: CollaborationTicketServiceOptions) {
  /**
   * The document's room, read before the access that admits someone to it. Taking access away
   * moves the document to its next room, so access that was already gone never opens that one.
   */
  async function currentRoom(documentId: string): Promise<TicketRoom | undefined> {
    return database
      .selectFrom('document')
      .select(['id', 'collaborationEpoch', 'collaborationFormat'])
      .where('id', '=', documentId)
      .where('deletedAt', 'is', null)
      .where('disabledAt', 'is', null)
      .executeTakeFirst()
  }

  /**
   * The room as it is now, unless the document has moved to its next one, which starts the ticket
   * over, or can no longer be opened.
   */
  async function sameRoom(room: TicketRoom): Promise<TicketRoom> {
    const current = await currentRoom(room.id)
    if (!current) throw new DocumentNotFoundError()
    if (current.collaborationEpoch !== room.collaborationEpoch) throw new RoomReplacedError()
    return current
  }

  /** The room of the document a link shares (`currentRoom`). */
  async function sharedRoom(shareId: string): Promise<TicketRoom | undefined> {
    const share = await database
      .selectFrom('documentShare')
      .select('documentId')
      .where('id', '=', shareId)
      .executeTakeFirst()
    return share && (await currentRoom(share.documentId))
  }

  /**
   * The permission a ticket carries: an owner at their storage limit leaves their documents
   * read-only, so whoever could edit them views them instead, and the ticket says why.
   */
  async function ticketPermission(documentId: string, permission: DocumentPermission) {
    if (
      permission === 'edit' &&
      (await storageLimitReached(database, policy, { documentId }, deploymentMode))
    ) {
      return { permission: 'view' as const, readOnly: 'storage-limit' as const }
    }
    return { permission }
  }

  /**
   * The permission a ticket carries in a room a newer build may have converted. An editor that
   * joins a room converts the document there to how its build records it, so the room keeps the
   * newest format such an editor's ticket named, and a build that records an older one, or does
   * not say, views it instead: its edits would write the document back in its own format and undo
   * what was converted. A format newer than this server's own is one no released build records,
   * so it is not kept and its editor views: Cloud deploys before the builds that raise it.
   *
   * An editor that said its format and is behind the room's is told so (`editor-outdated`), so it
   * can offer to update; one that said none is a build that reads no such reason and is not told.
   *
   * Only the room the ticket is for keeps the format. Once the document has moved to its next
   * room, whoever asked may not enter it, and must not close it to older builds.
   */
  async function formatPermission(
    document: TicketRoom,
    request: CollaborationTicketRequest | undefined,
    permission: DocumentPermission
  ): Promise<{
    permission: DocumentPermission
    treeFormat: number
    readOnly?: CollaborationReadOnly
  }> {
    const format = request?.treeFormat ?? 0
    const view = { permission: 'view' as const, treeFormat: format }
    if (permission !== 'edit') return view
    if (format < document.collaborationFormat) {
      return request?.treeFormat === undefined ? view : { ...view, readOnly: 'editor-outdated' }
    }
    if (format > TREE_FORMAT) return view
    if (format > document.collaborationFormat) {
      const raised = await database
        .updateTable('document')
        .set({ collaborationFormat: format })
        .where('id', '=', document.id)
        .where('collaborationEpoch', '=', document.collaborationEpoch)
        .where('collaborationFormat', '<', format)
        .where('deletedAt', 'is', null)
        .where('disabledAt', 'is', null)
        .executeTakeFirst()
      if (raised.numUpdatedRows === 0n) {
        // Another ticket raised it since it was read, perhaps past this build.
        return formatPermission(await sameRoom(document), request, permission)
      }
    }
    return { permission, treeFormat: format }
  }

  /**
   * The permission and format a ticket carries. Storage is checked first, so only a ticket that
   * still edits records its format for the document, and the storage limit is the reason it gives
   * when both would leave it to view. The room is read again first: deciding who may enter took
   * a while, and the room may have been replaced, taken down, or joined by a newer build.
   */
  async function formattedPermission(
    document: TicketRoom,
    request: CollaborationTicketRequest | undefined,
    permission: DocumentPermission
  ) {
    const stored = await ticketPermission(document.id, permission)
    const formatted = await formatPermission(await sameRoom(document), request, stored.permission)
    const readOnly = stored.readOnly ?? formatted.readOnly
    return { ...formatted, ...(readOnly && { readOnly }) }
  }

  async function decideUserTicket(
    actor: CloudActor,
    documentId: string,
    request?: CollaborationTicketRequest
  ): Promise<CollaborationTicket> {
    const document = await currentRoom(documentId)
    const access = await resolveDocumentAccess(database, actor.userId, documentId)
    if (!access) throw new DocumentNotFoundError()
    if (policy) {
      const context = await workspacePolicyContext(
        database,
        { documentId },
        { actorId: actor.userId, deploymentMode }
      )
      if (!context || !(await policy.boolean(CLOUD_FEATURE_KEYS.collaboration, false, context))) {
        throw new DocumentNotFoundError()
      }
    }
    if (!document) throw new DocumentNotFoundError()
    return signCollaborationTicket({
      authSecret,
      documentId,
      principal: { kind: 'user', userId: actor.userId, name: actor.name, email: actor.email },
      ...(await formattedPermission(
        document,
        request,
        // A token that may only read, such as a view ticket, views the room whatever the account may do.
        actor.scopes && !scopesAllow(actor.scopes, 'documents:write') ? 'view' : access.permission
      )),
      roomEpoch: document.collaborationEpoch,
      relayURL
    })
  }

  async function decideShareTicket(
    shareId: string,
    input: ResolveDocumentShareInput & CollaborationTicketRequest,
    actor?: CloudActor
  ): Promise<CollaborationTicket> {
    const document = await sharedRoom(shareId)
    const resolved = await sharing.resolveShare(shareId, input, actor)
    if (policy) {
      const context = await workspacePolicyContext(
        database,
        { documentId: resolved.documentId },
        { actorId: actor?.userId, deploymentMode }
      )
      if (!context || !(await policy.boolean(CLOUD_FEATURE_KEYS.collaboration, false, context))) {
        throw new DocumentNotFoundError()
      }
      if (!actor && !(await policy.boolean(CLOUD_FEATURE_KEYS.guestPresence, false, context))) {
        throw new DocumentNotFoundError()
      }
    }
    if (!document) throw new DocumentNotFoundError()
    return signCollaborationTicket({
      authSecret,
      documentId: resolved.documentId,
      principal: resolved.principal,
      ...(await formattedPermission(document, input, resolved.permission)),
      roomEpoch: document.collaborationEpoch,
      relayURL
    })
  }

  return {
    async issueUserTicket(
      actor: CloudActor,
      documentId: string,
      request?: CollaborationTicketRequest
    ): Promise<CollaborationTicket> {
      return inCurrentRoom(() => decideUserTicket(actor, documentId, request))
    },

    async issueShareTicket(
      shareId: string,
      input: ResolveDocumentShareInput & CollaborationTicketRequest,
      actor?: CloudActor
    ): Promise<CollaborationTicket> {
      return inCurrentRoom(() => decideShareTicket(shareId, input, actor))
    }
  }
}

export type CollaborationTicketService = ReturnType<typeof createCollaborationTicketService>
