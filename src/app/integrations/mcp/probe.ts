import type { OAuthClientProvider } from '@modelcontextprotocol/client'

import { IS_TAURI } from '@open-pencil/core/constants'
import { DEADLINE_MS, isDeadline, withDeadline } from '@open-pencil/std/timing'

import { loadMCPClient } from './client'
import { MCPSignInRequiredError } from './oauth/provider'
import type { MCPSavedSignIn } from './oauth/session'
import { openMCPSession } from './tools'

/** Why a server did not answer a connection test, as Settings words it. */
export type MCPConnectionTestFailure =
  | 'missing-token'
  | 'sign-in'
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
  /** Signs the test in with OAuth: the sign-in made in the editor, or the one saved. */
  authProvider?: OAuthClientProvider | MCPSavedSignIn
}

type MCPSessionOpener = typeof openMCPSession

/** The token could not be read; the caller reports this, as it is not the server's answer. */
class MCPTokenReadError extends Error {
  constructor(message: string, options: ErrorOptions) {
    super(message, options)
    this.name = 'MCPTokenReadError'
  }
}

async function failureReason(error: unknown): Promise<MCPConnectionTestFailure> {
  if (isDeadline(error)) return 'timeout'
  if (error instanceof MCPSignInRequiredError) return 'sign-in'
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
 * Connects to the server as the chat would and lists its tools, then ends the session. Settings
 * tests a connection before it is saved, so the URL and token are the form's, not the stored ones.
 * Reading the token counts against the deadline; a failure to read it rejects with its cause.
 */
export async function testMCPConnection(
  probe: MCPConnectionProbe,
  signal?: AbortSignal,
  open: MCPSessionOpener = openMCPSession,
  deadlineMs: number = DEADLINE_MS.request
): Promise<MCPConnectionTestResult> {
  try {
    const tools = await withDeadline(
      deadlineMs,
      async (bounded) => {
        const token = probe.bearer
          ? await probe.token().catch((cause: unknown) => {
              throw new MCPTokenReadError('The saved token could not be read', { cause })
            })
          : null
        if (probe.bearer && !token) return null
        const headers = async (): Promise<Record<string, string>> =>
          token ? { Authorization: `Bearer ${token}` } : {}
        const session = await open(probe.url, headers, bounded, {
          endSessionWithinMs: DEADLINE_MS.probe,
          authProvider: probe.authProvider
        })
        try {
          return await session.listTools(bounded)
        } finally {
          void session.close().catch(() => undefined)
        }
      },
      signal
    )
    return tools ? { ok: true, tools: tools.length } : { ok: false, reason: 'missing-token' }
  } catch (error) {
    if (signal?.aborted) throw error
    if (error instanceof MCPTokenReadError) throw error.cause
    return { ok: false, reason: await failureReason(error) }
  }
}
