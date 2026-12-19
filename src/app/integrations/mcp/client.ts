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
 */
export function mcpOAuthFetch(serverURL: string): typeof mcpFetch {
  if (!IS_TAURI) return mcpFetch
  const { origin } = new URL(serverURL)
  const guarded = createTauriFetch({ pageResource: { page_url: serverURL } })
  return (input, init) => {
    const target = new URL(input instanceof Request ? input.url : input)
    return target.origin === origin ? mcpFetch(input, init) : guarded(input, init)
  }
}
