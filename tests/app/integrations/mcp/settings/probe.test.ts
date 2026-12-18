import { expect, test } from 'bun:test'

import { effectScope, nextTick, ref } from 'vue'

import {
  createMCPConnectionDraft,
  mcpConnectionCredentialRef,
  type MCPConnection
} from '@/app/integrations/mcp'
import { useMCPConnectionTest } from '@/app/integrations/mcp/settings/probe'
import type { CredentialStatus } from '@/app/settings/credentials/types'

const connection: MCPConnection = {
  id: 'mcp-test',
  name: 'Test',
  enabled: true,
  transport: { type: 'streamable-http', url: 'https://example.com/mcp' },
  authentication: { type: 'bearer', credentialRef: mcpConnectionCredentialRef('mcp-test') }
}

test('a connection test sends the entered token, else the saved one unless it was cleared', async () => {
  const scope = effectScope()
  const draft = ref(createMCPConnectionDraft(connection))
  const token = ref('')
  const tokenStatus = ref<CredentialStatus>('configured')
  const credentialCleared = ref(false)
  const sent: (string | null)[] = []
  try {
    const state = scope.run(() =>
      useMCPConnectionTest(
        { draft, token, tokenStatus, credentialCleared },
        {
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
    credentialCleared.value = true
    await state.test()
    expect(sent).toEqual(['saved', 'entered', null])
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
        { draft, token: ref(''), tokenStatus: ref('missing'), credentialCleared: ref(false) },
        { savedToken: async () => null, test: async () => ({ ok: true, tools: 3 }) }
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
