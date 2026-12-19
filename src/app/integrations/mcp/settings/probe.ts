import { tryOnScopeDispose } from '@vueuse/core'
import { computed, ref, toRaw, watch, type Ref } from 'vue'

import { appCredentialServices } from '@/app/settings/credentials/app'
import { settingsErrorMessage } from '@/app/settings/credentials/errors'
import type { CredentialStatus } from '@/app/settings/credentials/types'

import type { MCPOAuthGrant, MCPOAuthGrantStore } from '../oauth/grant'
import { mcpOAuthProvider } from '../oauth/provider'
import { connectionAuthProvider } from '../oauth/session'
import { testMCPConnection, type MCPConnectionTestResult } from '../probe'
import {
  mcpConnectionCredentialRef,
  sameMCPConnectionURL,
  validateMCPConnectionURL
} from '../store'
import type { MCPConnection, MCPConnectionDraft, MCPConnectionID } from '../types'

const probeServices = {
  test: testMCPConnection,
  savedToken: (id: MCPConnectionID) =>
    appCredentialServices.resolver.resolve(mcpConnectionCredentialRef(id)),
  savedSignIn: (connection: MCPConnection) => connectionAuthProvider(connection)
}

/**
 * Tests the connection the editor shows: its URL, and the token entered or else the one saved. The
 * saved token is used only for an enabled connection still at its saved URL, unless the editor
 * cleared it. Save writes a connection disabled until its URL and token are both stored, so a
 * half-finished save, whose URL may not be the one its token belongs to, never lends its token. An
 * OAuth connection tests with the sign-in made in the editor, else the saved one given for the
 * same URL, which counts for no other; a token the test refreshes goes back where it came from, so
 * a save never writes a refresh token the server already spent. A result is dropped once the URL
 * or authentication changes.
 */
export function useMCPConnectionTest(
  state: {
    draft: Ref<MCPConnectionDraft>
    token: Ref<string>
    tokenStatus: Ref<CredentialStatus>
    credentialCleared: Ref<boolean>
    /** The sign-in made in the editor and not saved yet. */
    grant: Ref<MCPOAuthGrant | null>
    /** The URL the saved sign-in was given for, while it holds tokens. */
    grantURL: Ref<string | null>
    /** The connection as saved, if it is. */
    saved: Ref<MCPConnection | undefined>
  },
  services = probeServices
) {
  const result = ref<MCPConnectionTestResult | null>(null)
  const testing = ref(false)
  const error = ref('')
  let controller: AbortController | null = null
  /** The editor's sign-in as a test last refreshed it, which is no edit and keeps the result. */
  let refreshed: MCPOAuthGrant | null = null

  /** The editor's unsaved sign-in, written back when `test` refreshes it while it still runs. */
  const draftGrantStore = (test: AbortController): MCPOAuthGrantStore => ({
    read: async () => state.grant.value,
    write: async (next) => {
      if (controller !== test || test.signal.aborted) return
      refreshed = next
      state.grant.value = next
    }
  })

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
      !sameMCPConnectionURL(state.draft.value.url, saved.transport.url)
    ) {
      return null
    }
    return services.savedToken(saved.id)
  }

  /** The OAuth client the test signs in with; null when the connection has no sign-in to use. */
  function authProvider(url: string, test: AbortController) {
    if (state.draft.value.authenticationType !== 'oauth') return undefined
    let serverURL: string
    try {
      // As Sign in and Save write it, so the grant bound to that URL matches.
      serverURL = validateMCPConnectionURL(url).toString()
    } catch {
      return null
    }
    if (state.grant.value) return mcpOAuthProvider(serverURL, draftGrantStore(test))
    const saved = state.saved.value
    const signedInAt = state.grantURL.value
    if (saved?.transport.url !== serverURL || signedInAt !== serverURL) return null
    return services.savedSignIn(saved) ?? null
  }

  async function test(): Promise<void> {
    reset()
    const current = new AbortController()
    controller = current
    testing.value = true
    const entered = state.token.value.trim()
    try {
      const url = state.draft.value.url.trim()
      const oauth = authProvider(url, current)
      const outcome =
        oauth === null
          ? ({ ok: false, reason: 'sign-in' } as const)
          : await services.test(
              {
                url,
                bearer: state.draft.value.authenticationType === 'bearer',
                token: async () => entered || (await savedToken()),
                authProvider: oauth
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
    () =>
      [
        state.draft.value.id,
        state.draft.value.url,
        state.draft.value.authenticationType,
        state.token.value,
        state.credentialCleared.value,
        state.grant.value
      ] as const,
    (next, previous) => {
      const onlyRefreshed =
        next[5] !== null &&
        toRaw(next[5]) === refreshed &&
        next.slice(0, 5).every((value, index) => value === previous[index])
      if (!onlyRefreshed) reset()
    }
  )
  tryOnScopeDispose(reset)

  return { result, error, testing: computed(() => testing.value), test, reset }
}
