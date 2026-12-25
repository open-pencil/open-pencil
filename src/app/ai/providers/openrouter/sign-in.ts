import { startSignIn, type SignIn, type SignInFailure } from '../sign-in/attempt'
import { redirectCallback, redirectURL, type RedirectTarget } from '../sign-in/redirect'
import {
  exchangeOpenRouterCode,
  openRouterAuthorizationURL,
  OPENROUTER_CODE_LIFETIME_MS
} from './oauth'

const OPENROUTER_REDIRECT: RedirectTarget = {
  provider: 'openrouter',
  lifetimeMs: OPENROUTER_CODE_LIFETIME_MS
}

export type OpenRouterSignInFailure = SignInFailure | 'blocked'
export type OpenRouterSignIn = SignIn<string, 'blocked'>

export interface OpenRouterSignInOptions {
  signal: AbortSignal
  /** Prefills the name of the key OpenRouter creates. */
  keyLabel: string
}

/** Signs in to OpenRouter with OAuth PKCE and returns a new API key for this app. */
export function signInWithOpenRouter({
  signal,
  keyLabel
}: OpenRouterSignInOptions): OpenRouterSignIn {
  const callbackURL = redirectURL(OPENROUTER_REDIRECT)
  return startSignIn({
    signal,
    callback: (state) => redirectCallback(state, OPENROUTER_REDIRECT),
    authorizationURL: (pkce) => openRouterAuthorizationURL(callbackURL, pkce, keyLabel),
    exchange: (code, verifier) => exchangeOpenRouterCode(code, verifier)
  })
}
