import type { OAuthClientProvider } from '@modelcontextprotocol/client'

import {
  startSignIn,
  type SignIn,
  type SignInFailure,
  type SignInFlow
} from '@/app/ai/providers/sign-in/attempt'
import { redirectCallback } from '@/app/ai/providers/sign-in/redirect'

import { loadMCPClient, mcpOAuthFetch, type mcpFetch } from '../client'
import { memoryGrantStore, type MCPOAuthGrant } from './grant'
import { MCP_OAUTH_REDIRECT, mcpOAuthProvider } from './provider'

export type MCPSignInFailure = SignInFailure | 'blocked'
export type MCPSignIn = SignIn<MCPOAuthGrant, 'blocked'>

/**
 * Signs in to the MCP server at `serverURL` as MCP authorization describes: finds its
 * authorization server, registers OpenPencil there, and sends the person to its sign-in page. The
 * grant comes back unsaved, for the connection's editor to save with the connection.
 */
export interface MCPSignInOptions {
  serverURL: string
  signal: AbortSignal
  /** Reaches the server and its authorization server; `mcpOAuthFetch` unless given. */
  fetch?: typeof mcpFetch
  /** Where the redirect comes back; this app's callback page unless given. */
  callback?: SignInFlow<MCPOAuthGrant, 'blocked'>['callback']
  redirectURL?: string
}

export function signInToMCPServer({
  serverURL,
  signal,
  fetch = mcpOAuthFetch(serverURL),
  callback = (state) => redirectCallback(state, MCP_OAUTH_REDIRECT),
  redirectURL
}: MCPSignInOptions): MCPSignIn {
  const store = memoryGrantStore()
  let provider: OAuthClientProvider | null = null

  return startSignIn({
    signal,
    callback,
    // The SDK makes its own PKCE pair and asks for the page through `authorize`; only the state
    // is this attempt's, so the redirect is checked against it.
    async authorizationURL({ state }) {
      const asked: { page?: URL } = {}
      provider = mcpOAuthProvider(serverURL, store, {
        redirectURL,
        state,
        authorize: (url) => {
          asked.page = url
        }
      })
      const { auth } = await loadMCPClient()
      await auth(provider, { serverUrl: serverURL, fetchFn: fetch })
      if (!asked.page) throw new Error('The MCP server asked for no sign-in')
      return asked.page.href
    },
    async exchange(code, _verifier, iss) {
      if (!provider) throw new Error('The sign-in page was never opened')
      const { auth } = await loadMCPClient()
      await auth(provider, { serverUrl: serverURL, authorizationCode: code, iss, fetchFn: fetch })
      const grant = store.current
      if (!grant?.tokens) throw new Error('The MCP server gave no token')
      return grant
    }
  })
}
