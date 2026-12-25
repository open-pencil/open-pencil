import type {
  OAuthClientMetadata,
  OAuthClientProvider,
  OAuthDiscoveryState,
  StoredOAuthClientInformation,
  StoredOAuthTokens
} from '@modelcontextprotocol/client'

import { redirectURL, type RedirectTarget } from '@/app/ai/providers/sign-in/redirect'

import { grantFor, storedClient, storedTokens, type MCPOAuthGrantStore } from './grant'

/** How long a sign-in may wait for the server's redirect, as authorization codes rarely last longer. */
const SIGN_IN_LIFETIME_MS = 10 * 60 * 1000

/** Where an MCP server's authorization page sends the person back: `public/oauth/mcp*.html`. */
export const MCP_OAUTH_REDIRECT: RedirectTarget = {
  provider: 'mcp',
  lifetimeMs: SIGN_IN_LIFETIME_MS
}

/**
 * A connection's grant ran out and needs the person to sign in again, which only Settings starts;
 * a chat or an agent never opens a sign-in page on its own.
 */
export class MCPSignInRequiredError extends Error {
  override readonly name = 'MCPSignInRequiredError'
  constructor() {
    super('Sign in to this MCP server again in Settings')
  }
}

export interface MCPOAuthProviderOptions {
  /** Where the server sends the person back; this app's callback page unless given. */
  redirectURL?: string
  /** Shows the authorization page; left out where nobody is there to sign in. */
  authorize?: (url: URL) => void | Promise<void>
  /** The state the authorization page sends back, which ties the redirect to this sign-in. */
  state?: string
}

/**
 * OpenPencil as an OAuth client of the MCP server at `serverURL`, keeping its registration and
 * tokens in `store` (MCP authorization: discovery, dynamic client registration, PKCE, refresh).
 * It registers as a public client for the redirect this app receives, so each kind of app, the
 * browser's and the desktop's, registers on its own.
 */
export function mcpOAuthProvider(
  serverURL: string,
  store: MCPOAuthGrantStore,
  { authorize, state, redirectURL: given }: MCPOAuthProviderOptions = {}
): OAuthClientProvider {
  // Read when the SDK first asks, since only a sign-in or a registration needs it.
  const redirect = () => given ?? redirectURL(MCP_OAUTH_REDIRECT)
  // Both last for one sign-in, from the page opening to the code's exchange, which runs in this
  // same provider; the discovery state lets the SDK check that the authorization server that
  // answers the redirect is the one the sign-in started with.
  let verifier: string | null = null
  let discovery: OAuthDiscoveryState | undefined

  async function update(change: {
    client?: StoredOAuthClientInformation | null
    tokens?: StoredOAuthTokens | null
  }): Promise<void> {
    const grant = (await grantFor(store, serverURL)) ?? { serverURL }
    const next = { ...grant }
    if (change.client !== undefined)
      next.client = change.client ? storedClient(change.client) : undefined
    if (change.tokens !== undefined) {
      next.tokens = change.tokens ? storedTokens(change.tokens) : undefined
      next.savedAt = change.tokens ? Date.now() : undefined
    }
    await store.write(next)
  }

  return {
    get redirectUrl() {
      return redirect()
    },
    get clientMetadata(): OAuthClientMetadata {
      return {
        client_name: 'OpenPencil',
        redirect_uris: [redirect()],
        grant_types: ['authorization_code', 'refresh_token'],
        response_types: ['code'],
        token_endpoint_auth_method: 'none'
      }
    },
    ...(state ? { state: () => state } : {}),
    clientInformation: async () => (await grantFor(store, serverURL))?.client,
    saveClientInformation: (client) => update({ client }),
    tokens: async () => (await grantFor(store, serverURL))?.tokens,
    saveTokens: (tokens) => update({ tokens }),
    async redirectToAuthorization(url) {
      if (!authorize) throw new MCPSignInRequiredError()
      await authorize(url)
    },
    saveCodeVerifier(next) {
      verifier = next
    },
    codeVerifier() {
      if (verifier === null) throw new Error('No sign-in to this MCP server is under way')
      return verifier
    },
    saveDiscoveryState(next) {
      discovery = next
    },
    discoveryState: () => discovery,
    async invalidateCredentials(scope) {
      if (scope === 'verifier') verifier = null
      if (scope === 'discovery') discovery = undefined
      if (scope === 'all' || scope === 'client') await update({ client: null, tokens: null })
      else if (scope === 'tokens') await update({ tokens: null })
    }
  }
}
