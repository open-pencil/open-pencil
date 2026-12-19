import type { OAuthClientProvider } from '@modelcontextprotocol/client'

import { anySignal, DEADLINE_MS, withDeadline } from '@open-pencil/std/timing'

import { loadMCPClient, mcpOAuthFetch, type mcpFetch } from '../client'
import { enqueueMCPConnectionMutation } from '../mutations'
import { mcpConnectionSettings } from '../store'
import type { MCPConnection } from '../types'
import {
  connectionGrantStore,
  grantExpired,
  grantFor,
  type MCPOAuthGrant,
  type MCPOAuthGrantStore
} from './grant'
import { mcpOAuthProvider, MCPSignInRequiredError } from './provider'

/** Whether Settings still has `connection` signing in with OAuth at the same URL. */
function stillSignedIn(connection: MCPConnection): boolean {
  return mcpConnectionSettings.value.connections.some(
    (saved) =>
      saved.id === connection.id &&
      saved.authentication.type === 'oauth' &&
      saved.transport.url === connection.transport.url
  )
}

/**
 * `store`, written only while Settings still has `connection` signing in at the same URL and
 * `live` holds, so a refresh that ends after the connection was removed never writes it back.
 */
export function liveGrantStore(
  connection: MCPConnection,
  store: MCPOAuthGrantStore = connectionGrantStore(connection.id),
  live: () => boolean = () => true
): MCPOAuthGrantStore {
  return {
    read: () => store.read(),
    write: async (grant) => {
      if (live() && stillSignedIn(connection)) await store.write(grant)
    }
  }
}

/** The OAuth client a saved connection signs its sessions in with; none without OAuth. */
export function connectionOAuthProvider(
  connection: MCPConnection
): OAuthClientProvider | undefined {
  if (connection.authentication.type !== 'oauth') return undefined
  return mcpOAuthProvider(connection.transport.url, liveGrantStore(connection))
}

/**
 * Refreshes the grant in turn with Settings' changes to the connection. The changes wait for it,
 * so it ends by a deadline, after which it writes nothing.
 */
function refreshGrant(
  connection: MCPConnection,
  store: MCPOAuthGrantStore,
  {
    fetch,
    redirectURL,
    deadlineMs
  }: { fetch: typeof mcpFetch; redirectURL?: string; deadlineMs: number }
): Promise<MCPOAuthGrant | null> {
  const url = connection.transport.url
  return enqueueMCPConnectionMutation(connection.id, async () => {
    if (!stillSignedIn(connection)) return null
    // Another caller may have refreshed it while this one waited its turn.
    const current = await grantFor(store, url)
    if (!current?.tokens || !grantExpired(current)) return current
    let live = true
    const provider = mcpOAuthProvider(
      url,
      liveGrantStore(connection, store, () => live),
      { redirectURL }
    )
    const { auth } = await loadMCPClient()
    try {
      await withDeadline(deadlineMs, (signal) =>
        auth(provider, {
          serverUrl: url,
          fetchFn: (input, init) =>
            fetch(input, { ...init, signal: anySignal([init?.signal, signal]) })
        })
      )
    } finally {
      live = false
    }
    return grantFor(store, url)
  })
}

/**
 * A current access token for an OAuth connection, for agents that take the connection as headers
 * and cannot sign in themselves. A token about to expire is refreshed first; one that cannot be
 * refreshed needs the person to sign in again in Settings.
 */
export async function mcpOAuthAccessToken(
  connection: MCPConnection,
  {
    store = connectionGrantStore(connection.id),
    fetch = mcpOAuthFetch(connection.transport.url),
    redirectURL,
    deadlineMs = DEADLINE_MS.request
  }: {
    store?: MCPOAuthGrantStore
    fetch?: typeof mcpFetch
    redirectURL?: string
    deadlineMs?: number
  } = {}
): Promise<string> {
  let grant = await grantFor(store, connection.transport.url)
  if (grant?.tokens && grantExpired(grant)) {
    grant = await refreshGrant(connection, store, { fetch, redirectURL, deadlineMs })
  }
  const token = grant?.tokens?.access_token
  if (!token) throw new MCPSignInRequiredError()
  return token
}
