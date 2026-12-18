import { tryOnScopeDispose } from '@vueuse/core'
import { computed, ref, watch, type Ref } from 'vue'

import { appCredentialServices } from '@/app/settings/credentials/app'
import { settingsErrorMessage } from '@/app/settings/credentials/errors'
import type { CredentialStatus } from '@/app/settings/credentials/types'

import { testMCPConnection, type MCPConnectionTestResult } from '../probe'
import { mcpConnectionCredentialRef } from '../store'
import type { MCPConnectionDraft, MCPConnectionID } from '../types'

/** Whether `draft` names `saved`, as the store writes URLs normalized. */
function sameURL(draft: string, saved: string | undefined): boolean {
  if (!saved || !URL.canParse(draft.trim())) return false
  return new URL(draft.trim()).toString() === saved
}

const probeServices = {
  test: testMCPConnection,
  savedToken: (id: MCPConnectionID) =>
    appCredentialServices.resolver.resolve(mcpConnectionCredentialRef(id))
}

/**
 * Tests the connection the editor shows: its URL, and the token entered or else the one saved, unless
 * the editor cleared it or the URL is no longer the saved one, so a token never reaches a server it
 * was not saved for. A result is dropped once the URL or authentication changes.
 */
export function useMCPConnectionTest(
  state: {
    draft: Ref<MCPConnectionDraft>
    token: Ref<string>
    tokenStatus: Ref<CredentialStatus>
    credentialCleared: Ref<boolean>
    /** The URL the connection was saved with, the only place its saved token may be sent. */
    savedURL: Ref<string | undefined>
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
    const id = state.draft.value.id
    if (
      !id ||
      state.credentialCleared.value ||
      state.tokenStatus.value !== 'configured' ||
      !sameURL(state.draft.value.url, state.savedURL.value)
    ) {
      return null
    }
    return services.savedToken(id)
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
