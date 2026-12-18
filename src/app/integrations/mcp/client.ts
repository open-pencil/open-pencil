import { IS_TAURI } from '@open-pencil/core/constants'

import { tauriFetch } from '@/app/tauri/http'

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
