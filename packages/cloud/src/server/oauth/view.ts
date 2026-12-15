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

import { appConnection, bearerAppToken, resolveAppAccessToken } from './resource'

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
  /** When it was issued, in milliseconds: the consent it is checked against has them too. */
  iss_ms: v.number(),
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
    cid: grant.clientId,
    iss_ms: Date.now()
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
  const { sub, iss_ms: issuedAt, doc, wid, cid } = claims.output
  const connection = await appConnection(database, {
    userId: sub,
    clientId: cid,
    workspaceId: wid,
    issuedAt: new Date(issuedAt)
  })
  // The person may have taken reading back since, which ends the ticket as it ends the app's tokens.
  if (
    !connection?.scopes.some((scope) => scope === 'documents:read' || scope === 'documents:write')
  ) {
    return null
  }
  return { userId: sub, grant: { clientId: cid, workspaceId: wid, documentId: doc } }
}

/**
 * What an app's credential in `Authorization: Bearer` stands for: its access token, or a view
 * ticket, which reads its one document whatever the app's own scopes.
 */
export async function resolveAppBearer(
  database: Kysely<CloudDatabase>,
  { publicURL, authSecret }: { publicURL: string; authSecret: string },
  headers: Headers
) {
  const ticket = bearerViewTicket(headers)
  if (ticket) {
    const view = await resolveViewTicket(database, authSecret, ticket)
    if (!view) return null
    return {
      userId: view.userId,
      credential: 'view' as const,
      scopes: ['documents:read' as const],
      grant: view.grant
    }
  }
  const token = bearerAppToken(headers)
  const grant = token ? await resolveAppAccessToken(database, publicURL, token) : null
  return grant && { ...grant, credential: 'app' as const }
}
