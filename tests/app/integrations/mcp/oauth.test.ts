import { describe, expect, test } from 'bun:test'

import { createDeferred } from '@open-pencil/std/async'

import type { CallbackOutcome, SignInCallback } from '@/app/ai/providers/sign-in/attempt'
import {
  grantExpired,
  memoryGrantStore,
  parseMCPOAuthGrant,
  serializeMCPOAuthGrant,
  type MCPOAuthGrant
} from '@/app/integrations/mcp/oauth/grant'
import { mcpOAuthProvider, MCPSignInRequiredError } from '@/app/integrations/mcp/oauth/provider'
import { mcpOAuthAccessToken } from '@/app/integrations/mcp/oauth/session'
import { signInToMCPServer } from '@/app/integrations/mcp/oauth/sign-in'
import type { MCPConnection } from '@/app/integrations/mcp/types'

import {
  fakeAuthorizationServer,
  OAUTH_ISSUER,
  OAUTH_MCP_URL,
  OAUTH_REDIRECT_URL
} from '#tests/helpers/mcp/oauth'

const connection: MCPConnection = {
  id: 'mcp-oauth',
  name: 'Gallery',
  enabled: true,
  transport: { type: 'streamable-http', url: OAUTH_MCP_URL },
  authentication: {
    type: 'oauth',
    credentialRef: { integrationId: 'mcp', profileId: 'mcp-oauth', field: 'oauth' }
  }
}

/** A redirect the test answers by hand, once the sign-in page has opened. */
function handRedirect() {
  const outcome = createDeferred<CallbackOutcome>()
  const opened = createDeferred<URL>()
  const callback: SignInCallback = {
    open: (url) => opened.resolve(new URL(url)),
    wait: () => outcome.promise,
    close: () => undefined
  }
  return { callback: async () => callback, opened: opened.promise, redirect: outcome.resolve }
}

function grant(overrides: Partial<MCPOAuthGrant> = {}): MCPOAuthGrant {
  return {
    serverURL: OAUTH_MCP_URL,
    client: { client_id: 'client-1', issuer: OAUTH_ISSUER },
    tokens: {
      access_token: 'access-1',
      token_type: 'Bearer',
      refresh_token: 'refresh-1',
      issuer: OAUTH_ISSUER
    },
    savedAt: Date.now(),
    ...overrides
  }
}

describe('MCP OAuth sign-in', () => {
  test('registers OpenPencil, opens the server’s sign-in page, and trades the code for tokens', async () => {
    const server = fakeAuthorizationServer()
    const hand = handRedirect()
    const sign = signInToMCPServer({
      serverURL: OAUTH_MCP_URL,
      signal: new AbortController().signal,
      fetch: server.fetch,
      callback: hand.callback,
      redirectURL: OAUTH_REDIRECT_URL
    })
    const page = await hand.opened
    expect(`${page.origin}${page.pathname}`).toBe(`${OAUTH_ISSUER}/authorize`)
    expect(page.searchParams.get('client_id')).toBe('client-1')
    expect(page.searchParams.get('redirect_uri')).toBe(OAUTH_REDIRECT_URL)
    expect(page.searchParams.get('code_challenge_method')).toBe('S256')
    expect(page.searchParams.get('resource')).toBe(OAUTH_MCP_URL)
    expect(server.registrations).toEqual([
      expect.objectContaining({
        client_name: 'OpenPencil',
        redirect_uris: [OAUTH_REDIRECT_URL],
        token_endpoint_auth_method: 'none'
      })
    ])

    hand.redirect({ kind: 'code', code: 'code-1' })
    const result = await sign.result
    if (!result.ok) throw new Error(`Sign-in failed: ${result.reason}`)
    expect(result.value).toMatchObject({
      serverURL: OAUTH_MCP_URL,
      client: { client_id: 'client-1' },
      tokens: { access_token: 'access-1', refresh_token: 'refresh-1' }
    })
    const exchange = server.tokenRequests[0]
    expect(exchange?.get('grant_type')).toBe('authorization_code')
    expect(exchange?.get('code')).toBe('code-1')
    expect(exchange?.get('code_verifier')).toBeTruthy()
  })

  test('a redirect that carries another attempt’s state signs nobody in', async () => {
    const server = fakeAuthorizationServer()
    const hand = handRedirect()
    const sign = signInToMCPServer({
      serverURL: OAUTH_MCP_URL,
      signal: new AbortController().signal,
      fetch: server.fetch,
      callback: hand.callback,
      redirectURL: OAUTH_REDIRECT_URL
    })
    await hand.opened
    hand.redirect({ kind: 'mismatch' })
    expect(await sign.result).toEqual({ ok: false, reason: 'failed' })
    expect(server.tokenRequests).toEqual([])
  })
})

describe('MCP OAuth access tokens', () => {
  test('hands an agent the saved token while it is current', async () => {
    const server = fakeAuthorizationServer()
    const store = memoryGrantStore(grant())
    expect(await mcpOAuthAccessToken(connection, { store, fetch: server.fetch })).toBe('access-1')
    expect(server.tokenRequests).toEqual([])
  })

  test('refreshes a token about to expire, and keeps the new one', async () => {
    const server = fakeAuthorizationServer()
    const store = memoryGrantStore(
      grant({
        tokens: {
          access_token: 'stale',
          token_type: 'Bearer',
          expires_in: 30,
          refresh_token: 'refresh-0',
          issuer: OAUTH_ISSUER
        }
      })
    )
    const token = await mcpOAuthAccessToken(connection, {
      store,
      fetch: server.fetch,
      redirectURL: OAUTH_REDIRECT_URL
    })
    expect(token).toBe('access-1')
    expect(server.tokenRequests[0]?.get('grant_type')).toBe('refresh_token')
    expect(server.tokenRequests[0]?.get('refresh_token')).toBe('refresh-0')
    expect(store.current?.tokens?.access_token).toBe('access-1')
  })

  test('asks for a new sign-in without a grant, or with one given for another URL', async () => {
    const server = fakeAuthorizationServer()
    await expect(
      mcpOAuthAccessToken(connection, { store: memoryGrantStore(), fetch: server.fetch })
    ).rejects.toBeInstanceOf(MCPSignInRequiredError)
    await expect(
      mcpOAuthAccessToken(connection, {
        store: memoryGrantStore(grant({ serverURL: 'https://other.example.com/mcp' })),
        fetch: server.fetch
      })
    ).rejects.toBeInstanceOf(MCPSignInRequiredError)
  })

  test('never opens a sign-in page where nobody started one', async () => {
    const provider = mcpOAuthProvider(OAUTH_MCP_URL, memoryGrantStore(), {
      redirectURL: OAUTH_REDIRECT_URL
    })
    expect(() => provider.redirectToAuthorization(new URL(`${OAUTH_ISSUER}/authorize`))).toThrow(
      MCPSignInRequiredError
    )
  })
})

describe('MCP OAuth grants', () => {
  test('a token counts as expired a minute before its lifetime ends, and never without one', () => {
    const savedAt = 1_000_000
    const tokens = { access_token: 'a', token_type: 'Bearer', expires_in: 600 }
    expect(grantExpired(grant({ tokens, savedAt }), savedAt + 539_000)).toBe(false)
    expect(grantExpired(grant({ tokens, savedAt }), savedAt + 540_000)).toBe(true)
    expect(
      grantExpired(grant({ tokens: { access_token: 'a', token_type: 'Bearer' }, savedAt }), 1e15)
    ).toBe(false)
  })

  test('a stored grant reads back as saved, and anything else reads as none', () => {
    const saved = grant()
    expect(parseMCPOAuthGrant(serializeMCPOAuthGrant(saved))).toEqual(saved)
    expect(parseMCPOAuthGrant('{"tokens":{}}')).toBeNull()
    expect(parseMCPOAuthGrant('not json')).toBeNull()
  })
})
