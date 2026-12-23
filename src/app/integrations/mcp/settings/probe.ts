import { tryOnScopeDispose } from '@vueuse/core'
import { computed, ref, watch, type Ref } from 'vue'

import { appCredentialServices } from '@/app/settings/credentials/app'
import { settingsErrorMessage } from '@/app/settings/credentials/errors'
import type { CredentialStatus } from '@/app/settings/credentials/types'

import { testMCPConnection, type MCPConnectionTestResult } from '../probe'
import { mcpConnectionCredentialRef, validateMCPConnectionURL } from '../store'
import type { MCPConnection, MCPConnectionDraft, MCPConnectionID } from '../types'

/** Whether `draft` names `saved`, normalized as the store writes URLs. */
function sameURL(draft: string, saved: string): boolean {
  try {
    return validateMCPConnectionURL(draft.trim()).toString() === saved
  } catch {
    return false
  }
}

const probeServices = {
  test: testMCPConnection,
  savedToken: (id: MCPConnectionID) =>
    appCredentialServices.resolver.resolve(mcpConnectionCredentialRef(id))
}

/**
 * Tests the connection the editor shows: its URL, and the token entered or else the one saved. The
 * saved token is used only for an enabled connection still at its saved URL, unless the editor
 * cleared it. Save writes a connection disabled until its URL and token are both stored, so a
 * half-finished save, whose URL may not be the one its token belongs to, never lends its token. A
 * result is dropped once the URL or authentication changes.
 */
export function useMCPConnectionTest(
  state: {
    draft: Ref<MCPConnectionDraft>
    token: Ref<string>
    tokenStatus: Ref<CredentialStatus>
    credentialCleared: Ref<boolean>
    /** The connection as saved, if it is. */
    saved: Ref<MCPConnection | undefined>
  },
  services = probeServices
) {
  const result = ref<MCPConnectionTestResult | null>(null)
  const testing = ref(false)
  const error = ref('')
  let controller: AbortController | null = null

  function reset(): void {
    controller?.abort()
    controller = null
    testing.value = false
    result.value = null
    error.value = ''
  }

  async function savedToken(): Promise<string | null> {
    const saved = state.saved.value
    if (
      !saved?.enabled ||
      state.credentialCleared.value ||
      state.tokenStatus.value !== 'configured' ||
      !sameURL(state.draft.value.url, saved.transport.url)
    ) {
      return null
    }
    return services.savedToken(saved.id)
  }

  async function test(): Promise<void> {
    reset()
    const current = new AbortController()
    controller = current
    testing.value = true
    const entered = state.token.value.trim()
    try {
      const outcome = await services.test(
        {
          url: state.draft.value.url.trim(),
          bearer: state.draft.value.authenticationType === 'bearer',
          token: async () => entered || (await savedToken())
        },
        current.signal
      )
      if (controller === current) result.value = outcome
    } catch (cause) {
      // A newer test, an edit, or the editor closing aborts this one; otherwise the saved token
      // could not be read.
      if (controller === current && !current.signal.aborted)
        error.value = settingsErrorMessage(cause)
    } finally {
      if (controller === current) {
        controller = null
        testing.value = false
      }
    }
  }

  watch(
    () => [
      state.draft.value.id,
      state.draft.value.url,
      state.draft.value.authenticationType,
      state.token.value,
      state.credentialCleared.value
    ],
    reset
  )
  tryOnScopeDispose(reset)

  return { result, error, testing: computed(() => testing.value), test, reset }
}
