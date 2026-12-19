import { afterEach, beforeEach, expect, test } from 'bun:test'

import { effectScope, ref } from 'vue'

import {
  createMCPConnectionDraft,
  mcpConnectionSettingsSnapshot,
  replaceMCPConnectionSettings,
  setMCPConnectionGrant,
  type MCPConnection
} from '@/app/integrations/mcp'
import { serializeMCPOAuthGrant, type MCPOAuthGrant } from '@/app/integrations/mcp/oauth/grant'
import { connectionServices } from '@/app/integrations/mcp/settings/credentials'
import { useMCPConnectionSettings } from '@/app/integrations/mcp/settings/use'
import type { MCPConnectionSettings } from '@/app/integrations/mcp/types'

const connection: MCPConnection = {
  id: 'mcp-test',
  name: 'Test',
  enabled: true,
  transport: { type: 'streamable-http', url: 'https://example.com/mcp' },
  authentication: { type: 'none' }
}

test('an OAuth connection saves the sign-in made in the editor, and cannot be enabled without one', async () => {
  const scope = effectScope()
  const grants: (string | null)[] = []
  const saved: { type: string; enabled: boolean }[] = []
  const grant = ref<MCPOAuthGrant | null>(null)
  try {
    const state = scope.run(() =>
      useMCPConnectionSettings(
        ref(createMCPConnectionDraft()),
        ref(''),
        ref({ bearerTokenRequired: 'Required', signInRequired: 'Sign in' }),
        {
          status: async () => 'missing',
          grantStatus: async () => 'missing',
          grantURL: async () => null,
          setCredential: async () => undefined,
          setGrant: async (_id, value) => {
            grants.push(value)
          },
          save: (draft) => {
            saved.push({ type: draft.authenticationType, enabled: draft.enabled })
            return { ...connection, id: draft.id ?? connection.id }
          },
          remove: async () => undefined
        },
        { grant, reset: () => undefined }
      )
    )
    if (!state) throw new Error('Missing scope')
    state.startAdd()
    state.draft.value.name = 'Gallery'
    state.draft.value.url = 'https://example.com/mcp'
    state.draft.value.authenticationType = 'oauth'
    state.draft.value.enabled = true
    expect(await state.save()).toBe('failed')
    expect(state.error.value).toBe('Sign in')
    expect(grants).toEqual([])

    grant.value = {
      serverURL: 'https://example.com/mcp',
      tokens: { access_token: 'signed-in', token_type: 'Bearer' }
    }
    expect(await state.save()).toBe('saved')
    expect(grants).toHaveLength(1)
    expect(JSON.parse(grants[0] ?? '')).toMatchObject({ tokens: { access_token: 'signed-in' } })
    expect(saved.at(-1)).toEqual({ type: 'oauth', enabled: true })
    expect(grant.value).toBeNull()
    expect(state.grantStatus.value).toBe('configured')

    // Leaving OAuth removes the saved sign-in.
    state.draft.value.authenticationType = 'none'
    expect(await state.save()).toBe('saved')
    expect(grants.at(-1)).toBeNull()
  } finally {
    scope.stop()
  }
})

const SIGNED_IN_AT = 'https://example.com/mcp'
const MOVED_TO = 'https://moved.example.com/mcp'

let original: MCPConnectionSettings
beforeEach(() => {
  original = mcpConnectionSettingsSnapshot()
})
afterEach(() => replaceMCPConnectionSettings(original))

test('a connection moved to another URL is no longer signed in, and its old sign-in goes on save', async () => {
  const scope = effectScope()
  const oauth: MCPConnection = {
    ...connection,
    enabled: false,
    authentication: {
      type: 'oauth',
      credentialRef: { integrationId: 'mcp', profileId: connection.id, field: 'oauth' }
    }
  }
  replaceMCPConnectionSettings({ version: 1, connections: [oauth] })
  let grantURL: string | null = SIGNED_IN_AT
  const grants: (string | null)[] = []
  try {
    const state = scope.run(() =>
      useMCPConnectionSettings(
        ref(createMCPConnectionDraft()),
        ref(''),
        ref({ bearerTokenRequired: 'Required', signInRequired: 'Sign in' }),
        {
          status: async () => 'missing',
          grantStatus: async () => 'configured',
          grantURL: async () => grantURL,
          setCredential: async () => undefined,
          setGrant: async (_id, value) => {
            grants.push(value)
            if (value === null) grantURL = null
          },
          save: (draft) => ({
            ...oauth,
            enabled: draft.enabled,
            transport: { type: 'streamable-http', url: draft.url }
          }),
          remove: async () => undefined
        }
      )
    )
    if (!state) throw new Error('Missing scope')
    expect(await state.startEdit(oauth.id)).toBe(true)
    expect(state.signedInAt(state.draft.value.url)).toBe(true)
    expect(state.signedInAt('https://EXAMPLE.com/mcp')).toBe(true)

    state.draft.value.url = MOVED_TO
    expect(state.signedInAt(state.draft.value.url)).toBe(false)
    expect(await state.save()).toBe('saved')
    expect(grants).toEqual([null])
    expect(state.grantURL.value).toBeNull()

    // Reopened at the new URL, it reads the saved sign-in's own URL, not the connection's.
    grantURL = SIGNED_IN_AT
    replaceMCPConnectionSettings({
      version: 1,
      connections: [{ ...oauth, transport: { type: 'streamable-http', url: MOVED_TO } }]
    })
    expect(await state.startEdit(oauth.id)).toBe(true)
    expect(state.signedInAt(state.draft.value.url)).toBe(false)
    state.draft.value.enabled = true
    expect(await state.save()).toBe('failed')
    expect(state.error.value).toBe('Sign in')
  } finally {
    scope.stop()
  }
})

test('a saved sign-in counts only while it holds tokens', async () => {
  const id = 'mcp-oauth-usable'
  try {
    await setMCPConnectionGrant(
      id,
      serializeMCPOAuthGrant({ serverURL: SIGNED_IN_AT, client: { client_id: 'client-1' } })
    )
    expect(await connectionServices.grantURL(id)).toBeNull()
    await setMCPConnectionGrant(
      id,
      serializeMCPOAuthGrant({
        serverURL: SIGNED_IN_AT,
        client: { client_id: 'client-1' },
        tokens: { access_token: 'signed-in', token_type: 'Bearer' }
      })
    )
    expect(await connectionServices.grantURL(id)).toBe(SIGNED_IN_AT)
  } finally {
    await setMCPConnectionGrant(id, null)
  }
})
