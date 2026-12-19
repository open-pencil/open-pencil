import { compact, isEqual } from 'es-toolkit'

import { describeDiagnosticError, recordMCPConnectionFailure } from '@/app/diagnostics'
import { appCredentialServices } from '@/app/settings/credentials/app'

import { mcpOAuthAccessToken } from './oauth/session'
import { enabledMCPConnections } from './store'
import type { MCPConnection } from './types'

async function recorded<T>(read: () => Promise<T>): Promise<T> {
  try {
    return await read()
  } catch (error) {
    recordMCPConnectionFailure({ operation: 'connect', ...describeDiagnosticError(error) })
    throw error
  }
}

async function bearerHeaders(connection: MCPConnection): Promise<Record<string, string>> {
  if (connection.authentication.type !== 'bearer') return {}
  const token = await appCredentialServices.resolver.resolve(
    connection.authentication.credentialRef
  )
  if (!token) throw new Error('MCP connection needs a bearer token')
  return { Authorization: `Bearer ${token}` }
}

/**
 * The headers OpenPencil's own requests to an outside MCP connection carry: its bearer token, when
 * it has one. An OAuth connection's session signs its requests in itself (`connectionOAuthProvider`).
 */
export function mcpConnectionHeaders(connection: MCPConnection): Promise<Record<string, string>> {
  return recorded(() => bearerHeaders(connection))
}

/**
 * The headers an agent that takes the connection as configuration sends, such as a coding agent
 * over ACP or Pi: the bearer token, or an OAuth connection's current access token, which the agent
 * keeps for its session.
 */
function mcpAgentHeaders(connection: MCPConnection): Promise<Record<string, string>> {
  return recorded(async () =>
    connection.authentication.type === 'oauth'
      ? { Authorization: `Bearer ${await mcpOAuthAccessToken(connection)}` }
      : bearerHeaders(connection)
  )
}

/**
 * The enabled connections an agent starts with, and the headers for each. One whose OAuth sign-in
 * cannot be used is left out, and recorded, rather than keeping the agent from starting; so is
 * one Settings changed or removed while the others' sign-ins were read.
 */
export async function mcpAgentConnections(): Promise<
  { connection: MCPConnection; headers: Record<string, string> }[]
> {
  const ready = await Promise.all(
    enabledMCPConnections.value.map(async (connection) => {
      try {
        return { connection, headers: await mcpAgentHeaders(connection) }
      } catch (error) {
        if (connection.authentication.type === 'oauth') return null
        throw error
      }
    })
  )
  return compact(ready).filter(({ connection }) =>
    enabledMCPConnections.value.some((enabled) => isEqual(enabled, connection))
  )
}
