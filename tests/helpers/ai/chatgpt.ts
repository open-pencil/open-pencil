import { encode } from 'js-base64'

import type { ChatGPTCredential } from '@/app/ai/providers/chatgpt/credential'
import { CHATGPT_TOKEN_URL } from '@/app/ai/providers/chatgpt/oauth'
import type { FetchFunction } from '@/app/http/types'

const AUTH_CLAIM = 'https://api.openai.com/auth'

/** An unsigned JWT; the app reads its own token responses without verifying them. */
export function jwt(payload: Record<string, unknown>): string {
  return `${encode('{"alg":"none"}', true)}.${encode(JSON.stringify(payload), true)}.sig`
}

export const accessToken = jwt({ [AUTH_CLAIM]: { chatgpt_account_id: 'acct-1' } })
export const idToken = jwt({
  email: 'person@example.com',
  [AUTH_CLAIM]: { chatgpt_plan_type: 'plus' }
})

export function credential(patch: Partial<ChatGPTCredential> = {}): ChatGPTCredential {
  return {
    access: 'access-1',
    refresh: 'refresh-1',
    expires: Date.now() + 60 * 60 * 1000,
    accountId: 'acct-1',
    email: 'person@example.com',
    plan: 'plus',
    ...patch
  }
}

export function tokenResponse(body: Record<string, unknown>): Response {
  return new Response(JSON.stringify(body), { headers: { 'content-type': 'application/json' } })
}

export interface ChatGPTSent {
  url: string
  headers: Headers
  body: string
  init: RequestInit | undefined
}

/**
 * Stands in for OpenAI's servers: a token refresh is answered with a new pair, and every other
 * request with what `answer` returns for it.
 */
export function chatGPTBackend(answer: (sent: ChatGPTSent) => Response) {
  const sent: ChatGPTSent[] = []
  const refreshes: string[] = []
  const fetchImpl: FetchFunction = async (input, init) => {
    const url = String(input)
    const body = typeof init?.body === 'string' ? init.body : ''
    if (url === CHATGPT_TOKEN_URL) {
      refreshes.push(new URLSearchParams(body).get('refresh_token') ?? '')
      return tokenResponse({
        access_token: accessToken,
        refresh_token: `refresh-${refreshes.length + 1}`,
        expires_in: 3600
      })
    }
    const request = { url, headers: new Headers(init?.headers), body, init }
    sent.push(request)
    return answer(request)
  }
  return { sent, refreshes, fetchImpl }
}
