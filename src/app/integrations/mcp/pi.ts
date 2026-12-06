import {
  MCP_AGENT_HEADER,
  MCP_CHAT_HEADER,
  OPEN_PENCIL_MCP_SERVER
} from '@open-pencil/core/constants'

import { getMCPClientToken } from '@/app/automation/mcp/client-token'
import { getMCPServerURL } from '@/app/automation/mcp/spawn'
import { describeDiagnosticError, recordMCPConnectionFailure } from '@/app/diagnostics'
import { appCredentialServices } from '@/app/settings/credentials/app'

import { enabledMCPConnections } from './store'
import type { MCPConnection } from './types'
export type PiMCPServer = {
  url: string
  headers?: Record<string, string>
  auth: false
}

async function externalPiMCPServer(connection: MCPConnection): Promise<PiMCPServer> {
  const headers: Record<string, string> = {}
  if (connection.authentication.type === 'bearer') {
    try {
      const token = await appCredentialServices.resolver.resolve(
        connection.authentication.credentialRef
      )
      if (!token) throw new Error('MCP connection needs a bearer token')
      headers.Authorization = `Bearer ${token}`
    } catch (error) {
      recordMCPConnectionFailure({ operation: 'connect', ...describeDiagnosticError(error) })
      throw error
    }
  }
  return {
    url: connection.transport.url,
    ...(Object.keys(headers).length ? { headers } : {}),
    auth: false
  }
}

export async function buildPiMCPServers(options?: {
  authorizationToken?: string | null
  /** The chat whose document the agent's calls go to unless they name another. */
  chat?: string
}): Promise<Record<string, PiMCPServer>> {
  const authorizationToken =
    options && 'authorizationToken' in options
      ? options.authorizationToken
      : await getMCPClientToken()
  const entries = await Promise.all(
    enabledMCPConnections.value.map(
      async (connection) => [connection.name, await externalPiMCPServer(connection)] as const
    )
  )
  // The Pi harness chat's tool calls show as its agent rather than an outside MCP client, and go
  // to its chat's document unless they name another.
  const headers: Record<string, string> = { [MCP_AGENT_HEADER]: 'harness' }
  if (options?.chat) headers[MCP_CHAT_HEADER] = options.chat
  if (authorizationToken) headers.Authorization = `Bearer ${authorizationToken}`
  return {
    ...Object.fromEntries(entries),
    [OPEN_PENCIL_MCP_SERVER]: { url: getMCPServerURL(), headers, auth: false }
  }
}
