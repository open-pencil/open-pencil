import type { AuthOptions } from '@modelcontextprotocol/client'
import { pick } from 'es-toolkit'

import { IS_TAURI } from '@open-pencil/core/constants'

import { createTauriFetch, tauriFetch } from '@/app/tauri/http'

/** The MCP client SDK, loaded once a chat or Settings first reaches an outside server. */
export function loadMCPClient() {
  return import('@modelcontextprotocol/client')
}

/**
 * How OpenPencil reaches outside MCP servers and their authorization servers: the desktop app
 * sends the requests itself, free of CORS; the browser needs each server to allow the page.
 */
export const mcpFetch = (input: RequestInfo | URL, init?: RequestInit): Promise<Response> =>
  IS_TAURI ? tauriFetch(input, init) : fetch(input, init)

/**
 * How OpenPencil signs in to the MCP server at `serverURL`. The server names the authorization
 * server to register with and send tokens to, so on desktop those requests go by the rule for a
 * page's files: a server on the internet leads only to public addresses, redirects included, and
 * one on this machine or its network leads anywhere. The server's own origin is the person's
 * choice and is reached as it is, since a company's name for it may resolve privately.
 *
 * A token request, which OAuth sends as a form wherever the server puts its endpoint, carries
 * credentials in its body. A redirect could repeat them in the clear or to another server, so its
 * redirects are refused, as a registration's are.
 */
export function mcpOAuthFetch(serverURL: string): typeof mcpFetch {
  const server = new URL(serverURL)
  const guarded = createTauriFetch({ pageResource: { page_url: serverURL } })
  return (input, init) => {
    const target = new URL(input instanceof Request ? input.url : input)
    const method = init?.method ?? (input instanceof Request ? input.method : 'GET')
    const headers = new Headers(init?.headers ?? (input instanceof Request ? input.headers : {}))
    const form = headers.get('Content-Type')?.startsWith('application/x-www-form-urlencoded')
    const signsIn = method.toUpperCase() !== 'GET' && (form || target.href !== server.href)
    const request: RequestInit | undefined = signsIn ? { ...init, redirect: 'manual' } : init
    return !IS_TAURI || target.origin === server.origin
      ? mcpFetch(input, request)
      : guarded(input, request)
  }
}

/** A request no server answers without a sign-in it requires, and which starts no session. */
const PING = JSON.stringify({ jsonrpc: '2.0', id: 1, method: 'ping' })

/**
 * Where the server says its sign-in is described, and the scope it asks for, as its 401 answer
 * names them: `refusal` when a request already got one, else the answer to an unsigned ping. Empty
 * for a server that names neither, whose sign-in the SDK looks for at the well-known addresses.
 */
export async function mcpSignInChallenge(
  serverURL: string,
  { fetch, signal, refusal }: { fetch: typeof mcpFetch; signal: AbortSignal; refusal?: Response }
): Promise<Pick<AuthOptions, 'resourceMetadataUrl' | 'scope'>> {
  const { extractWWWAuthenticateParams } = await loadMCPClient()
  let answer = refusal
  if (!answer) {
    try {
      answer = await fetch(serverURL, {
        method: 'POST',
        headers: {
          Accept: 'application/json, text/event-stream',
          'Content-Type': 'application/json'
        },
        body: PING,
        signal
      })
      void answer.body?.cancel().catch(() => undefined)
    } catch (error) {
      signal.throwIfAborted()
      // Its metadata may still answer where the server does not, such as without CORS.
      if (error instanceof TypeError) return {}
      throw error
    }
  }
  if (answer.status !== 401) return {}
  return pick(extractWWWAuthenticateParams(answer), ['resourceMetadataUrl', 'scope'])
}
