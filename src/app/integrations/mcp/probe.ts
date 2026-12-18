import { IS_TAURI } from '@open-pencil/core/constants'
import { DEADLINE_MS, isDeadline, withDeadline } from '@open-pencil/std/timing'

import { loadMCPClient, openMCPSession } from './tools'

/** Why a server did not answer a connection test, as Settings words it. */
export type MCPConnectionTestFailure =
  | 'missing-token'
  | 'auth'
  | 'not-found'
  | 'server-error'
  | 'not-mcp'
  | 'browser-network'
  | 'network'
  | 'timeout'

export type MCPConnectionTestResult =
  | { ok: true; tools: number }
  | { ok: false; reason: MCPConnectionTestFailure }

export type MCPConnectionProbe = {
  url: string
  /** Whether the connection sends a bearer token. */
  bearer: boolean
  /** The token entered or saved, read only for a connection with bearer authentication. */
  token: () => Promise<string | null>
}

type MCPSessionOpener = typeof openMCPSession

async function failureReason(error: unknown): Promise<MCPConnectionTestFailure> {
  if (isDeadline(error)) return 'timeout'
  const { SdkError, SdkHttpError, UnauthorizedError } = await loadMCPClient()
  if (error instanceof UnauthorizedError) return 'auth'
  if (error instanceof SdkHttpError) {
    if (error.status === 401 || error.status === 403) return 'auth'
    if (error.status === 404) return 'not-found'
    if (error.status >= 500) return 'server-error'
    return 'not-mcp'
  }
  if (error instanceof SdkError) return 'not-mcp'
  // `fetch` rejects with a `TypeError` when it gets no response; the browser gives a server that
  // does not allow CORS the same rejection.
  if (error instanceof TypeError) return IS_TAURI ? 'network' : 'browser-network'
  return 'not-mcp'
}

/**
 * Connects to the server as the chat would and lists its tools, then closes the session. Settings
 * tests a connection before it is saved, so the URL and token are the form's, not the stored ones.
 */
export async function testMCPConnection(
  probe: MCPConnectionProbe,
  signal?: AbortSignal,
  open: MCPSessionOpener = openMCPSession
): Promise<MCPConnectionTestResult> {
  const token = probe.bearer ? await probe.token() : null
  if (probe.bearer && !token) return { ok: false, reason: 'missing-token' }
  const headers = async (): Promise<Record<string, string>> =>
    token ? { Authorization: `Bearer ${token}` } : {}
  try {
    const tools = await withDeadline(
      DEADLINE_MS.request,
      async (bounded) => {
        const session = await open(probe.url, headers, bounded)
        try {
          return await session.listTools(bounded)
        } finally {
          void session.close().catch(() => undefined)
        }
      },
      signal
    )
    return { ok: true, tools: tools.length }
  } catch (error) {
    if (signal?.aborted) throw error
    return { ok: false, reason: await failureReason(error) }
  }
}
