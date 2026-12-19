import type { OAuthClientProvider } from '@modelcontextprotocol/client'

import { loadMCPClient, mcpFetch } from '../client'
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

/** The OAuth client a saved connection signs its sessions in with; none without OAuth. */
export function connectionOAuthProvider(
  connection: MCPConnection
): OAuthClientProvider | undefined {
  if (connection.authentication.type !== 'oauth') return undefined
  return mcpOAuthProvider(connection.transport.url, connectionGrantStore(connection.id))
}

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
 * Refreshes the grant in turn with Settings' changes to the connection, so a refresh that ends
 * after the connection was removed, or stopped using OAuth, never writes its grant back.
 */
function refreshGrant(
  connection: MCPConnection,
  store: MCPOAuthGrantStore,
  { fetch, redirectURL }: { fetch: typeof mcpFetch; redirectURL?: string }
): Promise<MCPOAuthGrant | null> {
  const url = connection.transport.url
  return enqueueMCPConnectionMutation(connection.id, async () => {
    if (!stillSignedIn(connection)) return null
    // Another caller may have refreshed it while this one waited its turn.
    const current = await grantFor(store, url)
    if (!current?.tokens || !grantExpired(current)) return current
    const guarded: MCPOAuthGrantStore = {
      read: () => store.read(),
      write: async (grant) => {
        if (stillSignedIn(connection)) await store.write(grant)
      }
    }
    const { auth } = await loadMCPClient()
    await auth(mcpOAuthProvider(url, guarded, { redirectURL }), { serverUrl: url, fetchFn: fetch })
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
    fetch = mcpFetch,
    redirectURL
  }: { store?: MCPOAuthGrantStore; fetch?: typeof mcpFetch; redirectURL?: string } = {}
): Promise<string> {
  let grant = await grantFor(store, connection.transport.url)
  if (grant?.tokens && grantExpired(grant)) {
    grant = await refreshGrant(connection, store, { fetch, redirectURL })
  }
  const token = grant?.tokens?.access_token
  if (!token) throw new MCPSignInRequiredError()
  return token
}
