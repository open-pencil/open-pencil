import * as v from 'valibot'

import { documentPermissionSchema } from './documents'

export const collaborationPrincipalSchema = v.variant('kind', [
  v.object({
    kind: v.literal('user'),
    userId: v.string(),
    name: v.string(),
    email: v.pipe(v.string(), v.email())
  }),
  v.object({
    kind: v.literal('guest'),
    guestId: v.string(),
    name: v.string()
  })
])
export type CollaborationPrincipal = v.InferOutput<typeof collaborationPrincipalSchema>

/**
 * Who the relay verified a peer to be, as it writes into that peer's presence under `cloud`, so
 * other peers can trust it over what the peer says of itself.
 */
export const cloudPresenceSchema = v.object({
  kind: v.picklist(['user', 'guest']),
  id: v.string(),
  name: v.string(),
  permission: documentPermissionSchema
})
export type CloudPresence = v.InferOutput<typeof cloudPresenceSchema>

/**
 * What an editor says of itself when it asks for a ticket: `treeFormat`, how it records a room's
 * document (`TREE_FORMAT` in `@open-pencil/collab`). Builds from before editors said so send none.
 */
export const collaborationTicketRequestSchema = v.object({
  treeFormat: v.optional(v.pipe(v.number(), v.safeInteger(), v.minValue(1)))
})
export type CollaborationTicketRequest = v.InferOutput<typeof collaborationTicketRequestSchema>

/** Why a ticket views a document its peer could otherwise edit (`CollaborationTicket.readOnly`). */
export const collaborationReadOnlySchema = v.picklist(['storage-limit', 'editor-outdated'])
export type CollaborationReadOnly = v.InferOutput<typeof collaborationReadOnlySchema>

export const collaborationTicketSchema = v.object({
  token: v.string(),
  provider: v.optional(v.picklist(['trystero', 'relay'])),
  serverURL: v.optional(v.pipe(v.string(), v.url())),
  documentId: v.pipe(v.string(), v.uuid()),
  roomId: v.string(),
  roomKey: v.pipe(v.string(), v.minLength(43), v.maxLength(128)),
  principal: collaborationPrincipalSchema,
  permission: documentPermissionSchema,
  /**
   * Why a peer whose access would let them edit may only view: `storage-limit` when the document's
   * owner holds their whole storage allowance, until they free space or their plan grows;
   * `editor-outdated` when a newer build opened the document to edit, until this one updates.
   * Only an editor that sent its `treeFormat` is told `editor-outdated`: builds from before it read
   * no other reason than `storage-limit`, and would turn the whole ticket away.
   */
  readOnly: v.optional(collaborationReadOnlySchema),
  roomEpoch: v.pipe(v.number(), v.integer(), v.minValue(0)),
  expiresAt: v.string(),
  serverEnforcedWrites: v.boolean(),
  /**
   * Whether the relay answers `RELAY_HEARTBEAT`. A relay from before it takes a ping for a
   * malformed frame and turns the peer away, so editors ask only a relay that says it answers.
   */
  relayHeartbeat: v.optional(v.boolean(), false)
})
export type CollaborationTicket = v.InferOutput<typeof collaborationTicketSchema>
