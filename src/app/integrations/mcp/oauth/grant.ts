import type { StoredOAuthClientInformation, StoredOAuthTokens } from '@modelcontextprotocol/client'
import * as v from 'valibot'

import { appCredentialServices } from '@/app/settings/credentials/app'
import { credentialRef } from '@/app/settings/credentials/reference'
import type { CredentialRef } from '@/app/settings/credentials/types'

import type { MCPConnectionID } from '../types'

/** How long before an access token expires that it counts as expired, so a request never races it. */
const EXPIRY_MARGIN_MS = 60_000

const clientSchema = v.object({
  client_id: v.pipe(v.string(), v.minLength(1)),
  client_secret: v.optional(v.string()),
  client_id_issued_at: v.optional(v.number()),
  client_secret_expires_at: v.optional(v.number()),
  issuer: v.optional(v.string())
})

const tokensSchema = v.object({
  access_token: v.pipe(v.string(), v.minLength(1)),
  token_type: v.string(),
  id_token: v.optional(v.string()),
  expires_in: v.optional(v.number()),
  scope: v.optional(v.string()),
  refresh_token: v.optional(v.string()),
  issuer: v.optional(v.string())
})

const grantSchema = v.object({
  /** The MCP server the grant was given for; it counts for no other URL. */
  serverURL: v.string(),
  /** How OpenPencil registered with the server's authorization server. */
  client: v.optional(clientSchema),
  tokens: v.optional(tokensSchema),
  /** When `tokens` were saved, in milliseconds since the epoch, which `expires_in` counts from. */
  savedAt: v.optional(v.number())
})
const grantJSONSchema = v.pipe(v.string(), v.parseJson(), grantSchema)

/** What a sign-in to an MCP server keeps: the registered client and its tokens, for one URL. */
export type MCPOAuthGrant = v.InferOutput<typeof grantSchema>

/** Where a connection's grant is kept: the credential store for a saved one, memory during sign-in. */
export interface MCPOAuthGrantStore {
  read(): Promise<MCPOAuthGrant | null>
  write(grant: MCPOAuthGrant): Promise<void>
}

/** The grant `store` holds for `serverURL`, if it was given for that URL. */
export async function grantFor(
  store: MCPOAuthGrantStore,
  serverURL: string
): Promise<MCPOAuthGrant | null> {
  const grant = await store.read()
  return grant?.serverURL === serverURL ? grant : null
}

/** Keeps only what `client` says about the registration, so no other field reaches the store. */
export function storedClient(client: StoredOAuthClientInformation): MCPOAuthGrant['client'] {
  return v.parse(clientSchema, {
    client_id: client.client_id,
    client_secret: client.client_secret,
    client_id_issued_at: client.client_id_issued_at,
    client_secret_expires_at: client.client_secret_expires_at,
    issuer: client.issuer
  })
}

/** Keeps only the token fields the SDK reads back. */
export function storedTokens(tokens: StoredOAuthTokens): MCPOAuthGrant['tokens'] {
  return v.parse(tokensSchema, {
    access_token: tokens.access_token,
    token_type: tokens.token_type,
    id_token: tokens.id_token,
    expires_in: tokens.expires_in,
    scope: tokens.scope,
    refresh_token: tokens.refresh_token,
    issuer: tokens.issuer
  })
}

/** Whether `grant`'s access token is past, or within a minute of, its expiry; false when unknown. */
export function grantExpired(grant: MCPOAuthGrant, now = Date.now()): boolean {
  const lifetime = grant.tokens?.expires_in
  if (lifetime === undefined || grant.savedAt === undefined) return false
  return grant.savedAt + lifetime * 1000 - EXPIRY_MARGIN_MS <= now
}

export function parseMCPOAuthGrant(text: string): MCPOAuthGrant | null {
  const parsed = v.safeParse(grantJSONSchema, text)
  return parsed.success ? parsed.output : null
}

export function serializeMCPOAuthGrant(grant: MCPOAuthGrant): string {
  return JSON.stringify(grant)
}

/** Where a connection's sign-in is kept, apart from a bearer token it may also have. */
export function mcpOAuthCredentialRef(id: MCPConnectionID): CredentialRef {
  return credentialRef('mcp', 'oauth', id)
}

/** A store held in memory, for a sign-in the editor has not saved yet. */
export function memoryGrantStore(initial: MCPOAuthGrant | null = null): MCPOAuthGrantStore & {
  readonly current: MCPOAuthGrant | null
} {
  let grant = initial
  return {
    get current() {
      return grant
    },
    read: async () => grant,
    write: async (next) => {
      grant = next
    }
  }
}

/** The grant a saved connection keeps in the credential store. */
export function connectionGrantStore(id: MCPConnectionID): MCPOAuthGrantStore {
  const reference = mcpOAuthCredentialRef(id)
  return {
    async read() {
      const text = await appCredentialServices.resolver.resolve(reference)
      return text ? parseMCPOAuthGrant(text) : null
    },
    write: (grant) => appCredentialServices.manager.set(reference, serializeMCPOAuthGrant(grant))
  }
}
