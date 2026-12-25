import { expect, test } from 'bun:test'

import { effectScope, nextTick, ref } from 'vue'

import { createDeferred } from '@open-pencil/std/async'

import {
  createMCPConnectionDraft,
  mcpConnectionCredentialRef,
  type MCPConnection
} from '@/app/integrations/mcp'
import type { MCPOAuthGrant } from '@/app/integrations/mcp/oauth/grant'
import { useMCPConnectionTest } from '@/app/integrations/mcp/settings/probe'
import type { CredentialStatus } from '@/app/settings/credentials/types'

const connection: MCPConnection = {
  id: 'mcp-test',
  name: 'Test',
  enabled: true,
  transport: { type: 'streamable-http', url: 'https://example.com/mcp' },
  authentication: { type: 'bearer', credentialRef: mcpConnectionCredentialRef('mcp-test') }
}

/** The OAuth state of a connection that never signed in. */
const signedOut = {
  grant: ref<MCPOAuthGrant | null>(null),
  grantURL: ref<string | null>(null)
}

test('a connection test sends the entered token, else the saved one unless it was cleared or the URL changed', async () => {
  const scope = effectScope()
  const draft = ref(createMCPConnectionDraft(connection))
  const token = ref('')
  const tokenStatus = ref<CredentialStatus>('configured')
  const credentialCleared = ref(false)
  const sent: (string | null)[] = []
  try {
    const state = scope.run(() =>
      useMCPConnectionTest(
        { draft, token, tokenStatus, credentialCleared, ...signedOut, saved: ref(connection) },
        {
          savedSignIn: () => undefined,
          savedToken: async () => 'saved',
          test: async (probe) => {
            sent.push(await probe.token())
            return { ok: true, tools: 0 }
          }
        }
      )
    )
    if (!state) throw new Error('Missing scope')
    await state.test()
    token.value = ' entered '
    await state.test()
    token.value = ''
    draft.value.url = 'https://elsewhere.example/mcp'
    await state.test()
    draft.value.url = connection.transport.url
    credentialCleared.value = true
    await state.test()
    expect(sent).toEqual(['saved', 'entered', null, null])
  } finally {
    scope.stop()
  }
})

test('editing the URL drops a connection test result', async () => {
  const scope = effectScope()
  const draft = ref(createMCPConnectionDraft(connection))
  try {
    const state = scope.run(() =>
      useMCPConnectionTest(
        {
          draft,
          token: ref(''),
          tokenStatus: ref('missing'),
          credentialCleared: ref(false),
          ...signedOut,
          saved: ref(connection)
        },
        {
          savedSignIn: () => undefined,
          savedToken: async () => null,
          test: async () => ({ ok: true, tools: 3 })
        }
      )
    )
    if (!state) throw new Error('Missing scope')
    await state.test()
    expect(state.result.value).toEqual({ ok: true, tools: 3 })
    draft.value.url = 'https://example.com/other'
    await nextTick()
    expect(state.result.value).toBeNull()
  } finally {
    scope.stop()
  }
})

test('a disabled connection lends no saved token, as a half-finished save leaves one disabled', async () => {
  const scope = effectScope()
  const sent: (string | null)[] = []
  try {
    const state = scope.run(() =>
      useMCPConnectionTest(
        {
          draft: ref(createMCPConnectionDraft(connection)),
          token: ref(''),
          tokenStatus: ref<CredentialStatus>('configured'),
          credentialCleared: ref(false),
          ...signedOut,
          saved: ref({ ...connection, enabled: false })
        },
        {
          savedSignIn: () => undefined,
          savedToken: async () => 'saved',
          test: async (probe) => {
            sent.push(await probe.token())
            return { ok: false, reason: 'missing-token' }
          }
        }
      )
    )
    if (!state) throw new Error('Missing scope')
    await state.test()
    expect(sent).toEqual([null])
  } finally {
    scope.stop()
  }
})

test('an OAuth connection tests with the sign-in made in the editor, and asks for one without it', async () => {
  const scope = effectScope()
  const draft = ref(createMCPConnectionDraft({ ...connection, authentication: { type: 'none' } }))
  draft.value.authenticationType = 'oauth'
  const grant = ref<MCPOAuthGrant | null>(null)
  const providers: boolean[] = []
  try {
    const state = scope.run(() =>
      useMCPConnectionTest(
        {
          draft,
          token: ref(''),
          tokenStatus: ref('missing'),
          credentialCleared: ref(false),
          grant,
          grantURL: ref<string | null>(null),
          saved: ref(connection)
        },
        {
          savedSignIn: () => undefined,
          savedToken: async () => null,
          test: async (probe) => {
            providers.push(probe.authProvider !== undefined && probe.authProvider !== null)
            return { ok: true, tools: 1 }
          }
        }
      )
    )
    if (!state) throw new Error('Missing scope')
    await state.test()
    expect(state.result.value).toEqual({ ok: false, reason: 'sign-in' })
    expect(providers).toEqual([])

    grant.value = {
      serverURL: connection.transport.url,
      tokens: { access_token: 'signed-in', token_type: 'Bearer' }
    }
    await nextTick()
    await state.test()
    expect(state.result.value).toEqual({ ok: true, tools: 1 })
    expect(providers).toEqual([true])
  } finally {
    scope.stop()
  }
})

test('a connection test signs in with the editor’s sign-in at the URL as typed, and keeps what it refreshes', async () => {
  const scope = effectScope()
  const draft = ref(createMCPConnectionDraft({ ...connection, authentication: { type: 'none' } }))
  draft.value.authenticationType = 'oauth'
  draft.value.url = 'https://EXAMPLE.com/mcp'
  const grant = ref<MCPOAuthGrant | null>({
    serverURL: connection.transport.url,
    tokens: { access_token: 'signed-in', token_type: 'Bearer', refresh_token: 'refresh-1' }
  })
  const sent: (string | undefined)[] = []
  try {
    const state = scope.run(() =>
      useMCPConnectionTest(
        {
          draft,
          token: ref(''),
          tokenStatus: ref('missing'),
          credentialCleared: ref(false),
          grant,
          grantURL: ref<string | null>(null),
          saved: ref(connection)
        },
        {
          savedSignIn: () => undefined,
          savedToken: async () => null,
          test: async (probe) => {
            const provider = probe.authProvider
            if (!provider || !('saveTokens' in provider)) throw new Error('No unsaved sign-in')
            sent.push((await provider.tokens())?.access_token)
            // The SDK refreshes the token during the test, spending the old refresh token.
            await provider.saveTokens({
              access_token: 'refreshed',
              token_type: 'Bearer',
              refresh_token: 'refresh-2'
            })
            return { ok: true, tools: 1 }
          }
        }
      )
    )
    if (!state) throw new Error('Missing scope')
    await state.test()
    await nextTick()
    expect(sent).toEqual(['signed-in'])
    expect(grant.value?.tokens).toMatchObject({
      access_token: 'refreshed',
      refresh_token: 'refresh-2'
    })
    expect(state.result.value).toEqual({ ok: true, tools: 1 })
  } finally {
    scope.stop()
  }
})

test('a test that was dropped no longer changes the editor’s sign-in', async () => {
  const scope = effectScope()
  const draft = ref(createMCPConnectionDraft({ ...connection, authentication: { type: 'none' } }))
  draft.value.authenticationType = 'oauth'
  const signedIn: MCPOAuthGrant = {
    serverURL: connection.transport.url,
    tokens: { access_token: 'signed-in', token_type: 'Bearer' }
  }
  const grant = ref<MCPOAuthGrant | null>(signedIn)
  const answer = createDeferred<undefined>()
  try {
    const state = scope.run(() =>
      useMCPConnectionTest(
        {
          draft,
          token: ref(''),
          tokenStatus: ref('missing'),
          credentialCleared: ref(false),
          grant,
          grantURL: ref<string | null>(null),
          saved: ref(connection)
        },
        {
          savedSignIn: () => undefined,
          savedToken: async () => null,
          test: async (probe) => {
            await answer.promise
            const provider = probe.authProvider
            if (!provider || !('saveTokens' in provider)) throw new Error('No unsaved sign-in')
            await provider.saveTokens({ access_token: 'late', token_type: 'Bearer' })
            return { ok: true, tools: 1 }
          }
        }
      )
    )
    if (!state) throw new Error('Missing scope')
    const testing = state.test()
    state.reset()
    answer.resolve(undefined)
    await testing
    expect(grant.value).toEqual(signedIn)
    expect(state.result.value).toBeNull()
  } finally {
    scope.stop()
  }
})
