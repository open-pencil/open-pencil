import type { McpServer } from '@agentclientprotocol/sdk/unstable'

import {
  MCP_AGENT_HEADER,
  MCP_DEFERS_TOOLS_HEADER,
  MCP_CHAT_HEADER,
  OPEN_PENCIL_MCP_SERVER
} from '@open-pencil/core/constants'

import { getMCPServerURL } from '@/app/automation/mcp/spawn'

import { mcpAgentConnections } from './headers'

export type BuiltInMCPServerOptions = {
  authorizationToken: string | null
  /** The chat the agent works for, so the app sees when that agent reaches its tools. */
  chat?: string
  /** Whether the agent needs the server's `call_mcp_tool`; see `ACPAgentDef.defersMCPTools`. */
  defersTools?: boolean
}

export function builtInMCPServer(options: BuiltInMCPServerOptions): McpServer {
  return {
    type: 'http',
    name: OPEN_PENCIL_MCP_SERVER,
    url: getMCPServerURL(),
    // An ACP chat's tool calls show as an ACP agent rather than an outside MCP client.
    headers: [
      { name: MCP_AGENT_HEADER, value: 'acp' },
      ...(options.chat ? [{ name: MCP_CHAT_HEADER, value: options.chat }] : []),
      ...(options.defersTools ? [{ name: MCP_DEFERS_TOOLS_HEADER, value: '1' }] : []),
      ...(options.authorizationToken
        ? [{ name: 'Authorization', value: `Bearer ${options.authorizationToken}` }]
        : [])
    ]
  }
}

export async function buildACPMCPServers(options: BuiltInMCPServerOptions): Promise<McpServer[]> {
  const external = (await mcpAgentConnections()).map(({ connection, headers }): McpServer => ({
    type: 'http',
    name: connection.name,
    url: connection.transport.url,
    headers: Object.entries(headers).map(([name, value]) => ({ name, value }))
  }))
  return [builtInMCPServer(options), ...external]
}
