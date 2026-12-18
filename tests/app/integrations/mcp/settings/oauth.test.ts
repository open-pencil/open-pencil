import { expect, test } from 'bun:test'

import { effectScope, ref } from 'vue'

import { createMCPConnectionDraft, type MCPConnection } from '@/app/integrations/mcp'
import type { MCPOAuthGrant } from '@/app/integrations/mcp/oauth/grant'
import { useMCPConnectionSettings } from '@/app/integrations/mcp/settings/use'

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
          grantMatches: async () => false,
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
