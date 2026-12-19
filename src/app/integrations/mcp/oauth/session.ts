import type { AuthProvider } from '@modelcontextprotocol/client'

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

export interface MCPOAuthSessionOptions {
  /** Where the sign-in is kept; the connection's credential unless given. */
  store?: MCPOAuthGrantStore
  fetch?: typeof mcpFetch
  redirectURL?: string
  /** How long a refresh may take, as Settings' changes to the connection wait for it. */
  deadlineMs?: number
}

/**
 * Refreshes the grant when its token is expired, or is `refused`, the one the server turned down.
 * It takes turns with Settings' changes to the connection, so it neither outlives a removal nor
 * overwrites a newer sign-in, and its turn ends by a deadline: once no write is under way, and
 * with no write after it.
 */
function refreshGrant(
  connection: MCPConnection,
  {
    store = connectionGrantStore(connection.id),
    fetch = mcpOAuthFetch(connection.transport.url),
    redirectURL,
    deadlineMs = DEADLINE_MS.request
  }: MCPOAuthSessionOptions,
  refused?: string
): Promise<MCPOAuthGrant | null> {
  const url = connection.transport.url
  return enqueueMCPConnectionMutation(connection.id, async () => {
    if (!stillSignedIn(connection)) return null
    // Another caller may have refreshed it, or a new sign-in replaced it, while this one waited.
    const current = await grantFor(store, url)
    if (!current?.tokens) return null
    if (!grantExpired(current) && current.tokens.access_token !== refused) return current

    let live = true
    let writing: Promise<void> = Promise.resolve()
    const provider = mcpOAuthProvider(
      url,
      {
        read: () => store.read(),
        write: async (grant) => {
          if (!live) return
          writing = store.write(grant)
          await writing
        }
      },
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
      // One that failed rejects the refresh itself, unless the deadline ended it first.
      await writing.catch(() => undefined)
    }
    return grantFor(store, url)
  })
}

/**
 * A current access token for an OAuth connection, refreshed first when it is about to expire. One
 * that cannot be refreshed needs the person to sign in again in Settings.
 */
export async function mcpOAuthAccessToken(
  connection: MCPConnection,
  options: MCPOAuthSessionOptions = {}
): Promise<string> {
  const store = options.store ?? connectionGrantStore(connection.id)
  let grant = await grantFor(store, connection.transport.url)
  if (grant?.tokens && grantExpired(grant)) {
    grant = await refreshGrant(connection, { ...options, store })
  }
  const token = grant?.tokens?.access_token
  if (!token) throw new MCPSignInRequiredError()
  return token
}

/**
 * Signs a saved connection's sessions in with its OAuth sign-in; none without OAuth. Every refresh
 * goes through `refreshGrant`, the one way a saved sign-in changes outside Settings.
 */
export function connectionAuthProvider(
  connection: MCPConnection,
  options: MCPOAuthSessionOptions = {}
): AuthProvider | undefined {
  if (connection.authentication.type !== 'oauth') return undefined
  let given: string | undefined
  return {
    async token() {
      given = await mcpOAuthAccessToken(connection, options)
      return given
    },
    async onUnauthorized() {
      const grant = await refreshGrant(connection, options, given)
      if (!grant?.tokens) throw new MCPSignInRequiredError()
    }
  }
}
