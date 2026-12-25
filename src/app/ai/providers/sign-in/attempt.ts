import { noop, once } from 'es-toolkit'

import { createDeferred } from '@open-pencil/std/async'

import { pkceChallenge, pkceSecrets, type PKCE } from './pkce'

export type SignInFailure = 'cancelled' | 'expired' | 'failed'
export type SignInResult<T, F extends string = never> =
  | { ok: true; value: T }
  | { ok: false; reason: SignInFailure | F }

export interface SignIn<T, F extends string = never> {
  /** Opens the provider's sign-in page again for the same attempt. */
  reopen: () => void
  result: Promise<SignInResult<T, F>>
}

/** What came back to the redirect: a code for this attempt, or why there is none. */
export type CallbackOutcome =
  /** `iss` names the authorization server that answered, when it says (RFC 9207). */
  | { kind: 'code'; code: string; iss?: string }
  | { kind: 'denied' | 'mismatch' | 'expired' | 'cancelled' }

/** Where the redirect returns: a popup, a deep link, or a loopback port. */
export interface SignInCallback {
  /** Shows the sign-in page; called again to reopen it. */
  open: (url: string) => void | Promise<void>
  wait: () => Promise<CallbackOutcome>
  /** Releases the popup, listener, or port. */
  close: () => void
}

export interface SignInFlow<T, F extends string = never> {
  signal: AbortSignal
  /**
   * Readies the redirect before the page opens. It is called before anything is awaited, so it
   * can open a popup within the click that started sign-in.
   */
  callback: (state: string) => Promise<SignInCallback | { failure: F }>
  /** The provider's sign-in page, which may take discovery or registration to find. */
  authorizationURL: (pkce: PKCE) => string | Promise<string>
  /** Trades the code for the result; `iss` is the authorization server the redirect named. */
  exchange: (code: string, verifier: string, iss?: string) => Promise<T>
}

const OUTCOME_FAILURES = {
  denied: 'cancelled',
  cancelled: 'cancelled',
  mismatch: 'failed',
  expired: 'expired'
} as const satisfies Record<Exclude<CallbackOutcome['kind'], 'code'>, SignInFailure>

/**
 * Reads a standard redirect query. Null for one that names another attempt, such as a sign-in under
 * way in another tab, which every listener hears and which ends none but its own; a redirect that
 * names no attempt ends this one.
 */
export function callbackOutcome(query: string, expectedState: string): CallbackOutcome | null {
  const params = new URLSearchParams(query)
  const state = params.get('state')
  if (!state) return { kind: 'mismatch' }
  if (state !== expectedState) return null
  const code = params.get('code')
  if (!code) return { kind: 'denied' }
  const iss = params.get('iss')
  return iss ? { kind: 'code', code, iss } : { kind: 'code', code }
}

class SignInAbortedError extends Error {
  constructor() {
    super('Sign-in was cancelled')
    this.name = 'SignInAbortedError'
  }
}

/** `promise`, or a rejection as soon as `signal` aborts. */
export async function abortable<T>(promise: Promise<T>, signal: AbortSignal): Promise<T> {
  if (signal.aborted) throw new SignInAbortedError()
  const aborted = createDeferred<never>()
  const abort = () => aborted.reject(new SignInAbortedError())
  signal.addEventListener('abort', abort, { once: true })
  try {
    return await Promise.race([promise, aborted.promise])
  } finally {
    signal.removeEventListener('abort', abort)
  }
}

/** Signs in with OAuth PKCE: opens the provider, waits for its redirect, and trades the code. */
export function startSignIn<T, F extends string = never>(flow: SignInFlow<T, F>): SignIn<T, F> {
  const { signal } = flow
  const secrets = pkceSecrets()
  const preparing = flow.callback(secrets.state)
  let reopen: () => void = noop

  const result = (async (): Promise<SignInResult<T, F>> => {
    let close: () => void = noop
    try {
      const callback = await preparing
      if ('failure' in callback) return { ok: false, reason: callback.failure }
      // Closed as soon as the attempt is cancelled, before a new attempt can claim the same port.
      close = once(callback.close)
      signal.addEventListener('abort', close, { once: true })
      const pkce = { ...secrets, challenge: await pkceChallenge(secrets.verifier) }
      if (signal.aborted) return { ok: false, reason: 'cancelled' }
      // Read once and raced with the page's discovery too, so the redirect's lifetime also ends
      // an attempt still finding the page.
      const waiting = callback.wait()
      const found = await abortable(
        Promise.race([
          Promise.resolve(flow.authorizationURL(pkce)).then((url) => ({ url })),
          waiting.then((early) => ({ early }))
        ]),
        signal
      )
      if ('early' in found) {
        // A code cannot come back for a page that never opened.
        const { kind } = found.early
        return { ok: false, reason: kind === 'code' ? 'failed' : OUTCOME_FAILURES[kind] }
      }
      const { url } = found
      reopen = () => void callback.open(url)
      await callback.open(url)
      const outcome = await abortable(waiting, signal)
      if (outcome.kind !== 'code') return { ok: false, reason: OUTCOME_FAILURES[outcome.kind] }
      const value = await abortable(flow.exchange(outcome.code, pkce.verifier, outcome.iss), signal)
      return { ok: true, value }
    } catch {
      return { ok: false, reason: signal.aborted ? 'cancelled' : 'failed' }
    } finally {
      signal.removeEventListener('abort', close)
      close()
    }
  })()

  return { reopen: () => reopen(), result }
}
