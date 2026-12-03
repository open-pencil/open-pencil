import { CLOUD_VIEW_TICKET_PREFIX } from '#cloud/contract'
import type { CloudAppGrant } from '#cloud/server/auth'
import type { CloudDatabase } from '#cloud/server/db'
import { hkdf } from '@noble/hashes/hkdf.js'
import { sha256 } from '@noble/hashes/sha2.js'
import { utf8ToBytes } from '@noble/hashes/utils.js'
import { parseAccessTokenAuthorization } from 'better-auth/oauth2'
import { jwtVerify, SignJWT } from 'jose'
import type { Kysely } from 'kysely'
import * as v from 'valibot'

import { appConnection } from './resource'

/** How long a view ticket opens its document: long enough to load it and keep its room. */
const VIEW_TICKET_LIFETIME_SECONDS = 15 * 60
const VIEW_TICKET_AUDIENCE = 'openpencil-cloud:view'

/** A key of the view tickets' own, so no other token the server signs passes for one. */
const viewTicketKey = (authSecret: string) =>
  hkdf(
    sha256,
    utf8ToBytes(authSecret),
    utf8ToBytes('openpencil-cloud:view-ticket'),
    new Uint8Array(),
    32
  )

const claimsSchema = v.object({
  sub: v.string(),
  iat: v.number(),
  doc: v.string(),
  wid: v.string(),
  cid: v.string()
})

/** The app's grant a view ticket is issued from, narrowed to the one document it shows. */
export type ViewTicketGrant = CloudAppGrant & { documentId: string }

/**
 * A ticket that shows one document read-only, for an app's widget to frame Cloud's embed with:
 * signed, short-lived, and good only while the app stays connected to the document's workspace.
 */
export async function signViewTicket(
  authSecret: string,
  grant: { userId: string; clientId: string; workspaceId: string; documentId: string }
): Promise<string> {
  const jwt = await new SignJWT({
    doc: grant.documentId,
    wid: grant.workspaceId,
    cid: grant.clientId
  })
    .setProtectedHeader({ alg: 'HS256', typ: 'JWT' })
    .setSubject(grant.userId)
    .setAudience(VIEW_TICKET_AUDIENCE)
    .setIssuedAt()
    .setExpirationTime(`${VIEW_TICKET_LIFETIME_SECONDS}s`)
    .sign(viewTicketKey(authSecret))
  return `${CLOUD_VIEW_TICKET_PREFIX}${jwt}`
}

/** A view ticket in `Authorization: Bearer`, when the header carries one. */
export function bearerViewTicket(headers: Headers): string | null {
  const authorization = parseAccessTokenAuthorization(headers.get('authorization') ?? undefined)
  if (authorization?.scheme !== 'Bearer') return null
  return authorization.token.startsWith(CLOUD_VIEW_TICKET_PREFIX) ? authorization.token : null
}

/** The account and document a live view ticket shows, or null for one expired, forged, or orphaned. */
export async function resolveViewTicket(
  database: Kysely<CloudDatabase>,
  authSecret: string,
  ticket: string
): Promise<{ userId: string; grant: ViewTicketGrant } | null> {
  const verified = await jwtVerify(
    ticket.slice(CLOUD_VIEW_TICKET_PREFIX.length),
    viewTicketKey(authSecret),
    { audience: VIEW_TICKET_AUDIENCE, algorithms: ['HS256'] }
  ).catch(() => null)
  const claims = verified ? v.safeParse(claimsSchema, verified.payload) : null
  if (!claims?.success) return null
  const { sub, iat, doc, wid, cid } = claims.output
  const connection = await appConnection(database, {
    userId: sub,
    clientId: cid,
    workspaceId: wid,
    issuedAt: new Date(iat * 1000)
  })
  if (!connection) return null
  return { userId: sub, grant: { clientId: cid, workspaceId: wid, documentId: doc } }
}
