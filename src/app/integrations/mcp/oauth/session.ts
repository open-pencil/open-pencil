import type { OAuthClientProvider } from '@modelcontextprotocol/client'

import { loadMCPClient, mcpFetch } from '../client'
import type { MCPConnection } from '../types'
import { connectionGrantStore, grantExpired, grantFor, type MCPOAuthGrantStore } from './grant'
import { mcpOAuthProvider, MCPSignInRequiredError } from './provider'

/** The OAuth client a saved connection signs its sessions in with; none without OAuth. */
export function connectionOAuthProvider(
  connection: MCPConnection
): OAuthClientProvider | undefined {
  if (connection.authentication.type !== 'oauth') return undefined
  return mcpOAuthProvider(connection.transport.url, connectionGrantStore(connection.id))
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
  const url = connection.transport.url
  let grant = await grantFor(store, url)
  if (grant?.tokens && grantExpired(grant)) {
    const { auth } = await loadMCPClient()
    await auth(mcpOAuthProvider(url, store, { redirectURL }), { serverUrl: url, fetchFn: fetch })
    grant = await grantFor(store, url)
  }
  const token = grant?.tokens?.access_token
  if (!token) throw new MCPSignInRequiredError()
  return token
}
