import { tryOnScopeDispose } from '@vueuse/core'
import { noop } from 'es-toolkit'
import { computed, ref, watch, type Ref } from 'vue'

import type { MCPOAuthGrant } from '../oauth/grant'
import { signInToMCPServer, type MCPSignIn, type MCPSignInFailure } from '../oauth/sign-in'
import { validateMCPConnectionURL } from '../store'
import type { MCPConnectionDraft } from '../types'

export type MCPSignInStatus = 'idle' | 'waiting' | MCPSignInFailure

const signInServices = { start: signInToMCPServer }

/**
 * Signs the connection being edited in to its server with OAuth. The grant stays here, unsaved,
 * until the editor saves the connection, and is dropped once the URL or the kind of authentication
 * changes, since a grant counts for the server it was given by. Opening another connection resets
 * it through `reset`.
 */
export function useMCPConnectionSignIn(draft: Ref<MCPConnectionDraft>, services = signInServices) {
  const grant = ref<MCPOAuthGrant | null>(null)
  const status = ref<MCPSignInStatus>('idle')
  let attempt: { controller: AbortController; sign: MCPSignIn } | null = null
  let reopen: () => void = noop
  /** Whether `sign` is still the attempt under way; a cancel or a newer sign-in replaces it. */
  const underWay = (sign: MCPSignIn) => attempt?.sign === sign

  function cancel(): void {
    attempt?.controller.abort()
    attempt = null
    reopen = noop
    if (status.value === 'waiting') status.value = 'idle'
  }

  function reset(): void {
    cancel()
    grant.value = null
    status.value = 'idle'
  }

  /** Starts a sign-in. Call it from the click itself: in the browser it opens a popup at once. */
  async function signIn(): Promise<void> {
    cancel()
    let serverURL: string
    try {
      serverURL = validateMCPConnectionURL(draft.value.url.trim()).toString()
    } catch {
      status.value = 'failed'
      return
    }
    const controller = new AbortController()
    const sign = services.start({ serverURL, signal: controller.signal })
    attempt = { controller, sign }
    reopen = sign.reopen
    status.value = 'waiting'
    const result = await sign.result
    // A cancel, a newer sign-in, or another connection opening replaced it meanwhile.
    if (!underWay(sign)) return
    attempt = null
    reopen = noop
    if (result.ok) {
      grant.value = result.value
      status.value = 'idle'
    } else {
      status.value = result.reason === 'cancelled' ? 'idle' : result.reason
    }
  }

  watch(
    () => [draft.value.url, draft.value.authenticationType],
    () => reset()
  )
  tryOnScopeDispose(cancel)

  return {
    grant,
    status,
    signingIn: computed(() => status.value === 'waiting'),
    signIn,
    reopen: () => reopen(),
    cancel,
    reset
  }
}
