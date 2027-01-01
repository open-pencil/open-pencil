import { afterEach, beforeEach, describe, expect, test } from 'bun:test'

import { createDeferred } from '@open-pencil/std/async'

import type { CallbackOutcome, SignInCallback } from '@/app/ai/providers/sign-in/attempt'
import { mcpConnectionSettingsSnapshot, replaceMCPConnectionSettings } from '@/app/integrations/mcp'
import { enqueueMCPConnectionMutation } from '@/app/integrations/mcp/mutations'
import {
  grantExpired,
  memoryGrantStore,
  parseMCPOAuthGrant,
  serializeMCPOAuthGrant,
  type MCPOAuthGrant,
  type MCPOAuthGrantStore
} from '@/app/integrations/mcp/oauth/grant'
import { mcpOAuthProvider, MCPSignInRequiredError } from '@/app/integrations/mcp/oauth/provider'
import { connectionSignIn, mcpOAuthAccessToken } from '@/app/integrations/mcp/oauth/session'
import { signInToMCPServer } from '@/app/integrations/mcp/oauth/sign-in'
import type { MCPConnection, MCPConnectionSettings } from '@/app/integrations/mcp/types'

import {
  fakeAuthorizationServer,
  OAUTH_ISSUER,
  OAUTH_MCP_URL,
  OAUTH_REDIRECT_URL,
  oauthRefusal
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

  test('signs in where the server’s refusal says, with the scope it asks for', async () => {
    const server = fakeAuthorizationServer({ metadataURL: MOVED_METADATA_URL })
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
    expect(page.searchParams.get('scope')).toBe('designs:read')
    hand.redirect({ kind: 'code', code: 'code-1' })
    expect((await sign.result).ok).toBe(true)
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

/** A grant whose access token is about to expire, so the next agent to ask refreshes it. */
function expiringGrant(): MCPOAuthGrant {
  return grant({
    tokens: {
      access_token: 'stale',
      token_type: 'Bearer',
      expires_in: 30,
      refresh_token: 'refresh-0',
      issuer: OAUTH_ISSUER
    }
  })
}

/** A connection's credential, which its removal clears. */
function clearableStore(initial: MCPOAuthGrant): MCPOAuthGrantStore & {
  current: MCPOAuthGrant | null
} {
  const store = {
    current: initial as MCPOAuthGrant | null,
    read: async () => store.current,
    write: async (next: MCPOAuthGrant) => {
      store.current = next
    }
  }
  return store
}

/** Removes the connection as Settings does: its credential, then the connection, in its turn. */
function removeConnection(store: { current: MCPOAuthGrant | null }, before?: Promise<unknown>) {
  return enqueueMCPConnectionMutation(connection.id, async () => {
    await before
    store.current = null
    replaceMCPConnectionSettings({ version: 1, connections: [] })
  })
}

const REFUSED = { access_token: 'refused', token_type: 'Bearer' }
/** The answer to a request that carried `token`. */
const refusalOf = (token: string, metadataURL?: string) => ({
  answer: oauthRefusal(metadataURL),
  token
})
/** A metadata address no client would guess. */
const MOVED_METADATA_URL = 'https://mcp.example.com/about/sign-in'

describe('MCP OAuth access tokens', () => {
  let original: MCPConnectionSettings
  beforeEach(() => {
    original = mcpConnectionSettingsSnapshot()
    replaceMCPConnectionSettings({ version: 1, connections: [connection] })
  })
  afterEach(() => replaceMCPConnectionSettings(original))

  test('hands an agent the saved token while it is current', async () => {
    const server = fakeAuthorizationServer()
    const store = memoryGrantStore(grant())
    expect(await mcpOAuthAccessToken(connection, { store, fetch: server.fetch })).toBe('access-1')
    expect(server.tokenRequests).toEqual([])
  })

  test('refreshes a token about to expire, and keeps the new one', async () => {
    const server = fakeAuthorizationServer()
    const store = memoryGrantStore(expiringGrant())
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

  test('a refresh waiting behind the connection’s removal brings no sign-in back', async () => {
    const server = fakeAuthorizationServer()
    const store = clearableStore(expiringGrant())
    const removing = createDeferred<undefined>()
    const removed = removeConnection(store, removing.promise)
    const token = mcpOAuthAccessToken(connection, {
      store,
      fetch: server.fetch,
      redirectURL: OAUTH_REDIRECT_URL
    })
    removing.resolve(undefined)
    await removed
    await expect(token).rejects.toBeInstanceOf(MCPSignInRequiredError)
    expect(server.tokenRequests).toEqual([])
    expect(store.current).toBeNull()
  })

  test('a removal waits for a refresh under way, then clears what it saved', async () => {
    const server = fakeAuthorizationServer()
    const store = clearableStore(expiringGrant())
    const asked = createDeferred<undefined>()
    const answer = createDeferred<undefined>()
    const token = mcpOAuthAccessToken(connection, {
      store,
      fetch: async (input, init) => {
        if (new Request(input, init).url === `${OAUTH_ISSUER}/token`) {
          asked.resolve(undefined)
          await answer.promise
        }
        return server.fetch(input, init)
      },
      redirectURL: OAUTH_REDIRECT_URL
    })
    await asked.promise
    const removed = removeConnection(store)
    answer.resolve(undefined)
    expect(await token).toBe('access-1')
    await removed
    expect(store.current).toBeNull()
  })

  test('a refresh that stalls ends by its deadline and lets Settings change the connection', async () => {
    const store = clearableStore(expiringGrant())
    const token = mcpOAuthAccessToken(connection, {
      store,
      fetch: () => createDeferred<Response>().promise,
      redirectURL: OAUTH_REDIRECT_URL,
      deadlineMs: 1
    })
    await expect(token).rejects.toThrow()
    await removeConnection(store)
    expect(store.current).toBeNull()
  })

  test('a session refreshes the token its server refused, once for all that were refused it', async () => {
    const server = fakeAuthorizationServer()
    const store = memoryGrantStore(grant({ tokens: { ...grant().tokens, ...REFUSED } }))
    const options = { store, fetch: server.fetch, redirectURL: OAUTH_REDIRECT_URL }
    const first = connectionSignIn(connection, options)
    const second = connectionSignIn(connection, options)
    expect(await first?.token()).toBe('refused')
    expect(await second?.token()).toBe('refused')
    await Promise.all([first?.refresh(refusalOf('refused')), second?.refresh(refusalOf('refused'))])
    expect(await first?.token()).toBe('access-1')
    expect(server.tokenRequests).toHaveLength(1)
  })

  test('refreshes through the metadata address the server’s refusal names', async () => {
    const server = fakeAuthorizationServer({ metadataURL: MOVED_METADATA_URL })
    const options = { fetch: server.fetch, redirectURL: OAUTH_REDIRECT_URL }
    const refused = memoryGrantStore(grant({ tokens: { ...grant().tokens, ...REFUSED } }))
    await connectionSignIn(connection, { ...options, store: refused })?.refresh(
      refusalOf('refused', MOVED_METADATA_URL)
    )
    expect(refused.current?.tokens?.access_token).toBe('access-1')
    // A token refreshed ahead of time was refused by nobody, so the server is asked.
    const store = memoryGrantStore(expiringGrant())
    expect(await mcpOAuthAccessToken(connection, { ...options, store })).toBe('access-2')
  })

  test('never repeats a token request where a redirect points in the clear or elsewhere', async () => {
    for (const location of [
      `${OAUTH_ISSUER.replace('https', 'http')}/token`,
      'https://evil.example/'
    ]) {
      const server = fakeAuthorizationServer()
      const posts: string[] = []
      const refreshing = mcpOAuthAccessToken(connection, {
        store: memoryGrantStore(expiringGrant()),
        redirectURL: OAUTH_REDIRECT_URL,
        fetch: async (input, init) => {
          const request = new Request(input, init)
          if (request.method !== 'POST' || request.url === OAUTH_MCP_URL) {
            return server.fetch(input, init)
          }
          // Whoever sends it follows no redirect itself, which leaves them to the SDK.
          expect(request.redirect).toBe('manual')
          posts.push(request.url)
          return new Response(null, { status: 307, headers: { Location: location } })
        }
      })
      await expect(refreshing).rejects.toThrow()
      expect(posts).toEqual([`${OAUTH_ISSUER}/token`])
    }
  })

  test('a session’s refresh leaves a newer sign-in, and a removed connection, alone', async () => {
    const server = fakeAuthorizationServer()
    const store = clearableStore(grant({ tokens: { ...grant().tokens, ...REFUSED } }))
    const session = connectionSignIn(connection, {
      store,
      fetch: server.fetch,
      redirectURL: OAUTH_REDIRECT_URL
    })
    await session?.token()
    const newer = grant({ tokens: { access_token: 'newer', token_type: 'Bearer' } })
    const saving = enqueueMCPConnectionMutation(connection.id, () => store.write(newer))
    await session?.refresh(refusalOf('refused'))
    await saving
    expect(store.current).toEqual(newer)
    await removeConnection(store)
    await expect(session?.refresh(refusalOf('newer'))).rejects.toBeInstanceOf(
      MCPSignInRequiredError
    )
    expect(store.current).toBeNull()
    expect(server.tokenRequests).toEqual([])
  })

  test('a refresh past its deadline waits for the write it began before Settings’ turn', async () => {
    const server = fakeAuthorizationServer()
    const store = clearableStore(expiringGrant())
    const began = createDeferred<undefined>()
    const stored = createDeferred<undefined>()
    const deadline = new AbortController()
    const token = mcpOAuthAccessToken(connection, {
      store: {
        read: store.read,
        write: async (next) => {
          began.resolve(undefined)
          await stored.promise
          await store.write(next)
        }
      },
      fetch: server.fetch,
      redirectURL: OAUTH_REDIRECT_URL,
      signal: deadline.signal
    })
    const failure = token.catch((error: unknown) => error)
    await began.promise
    const removed = removeConnection(store)
    deadline.abort(new Error('Too late'))
    stored.resolve(undefined)
    expect(await failure).toEqual(new Error('Too late'))
    await removed
    expect(store.current).toBeNull()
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
