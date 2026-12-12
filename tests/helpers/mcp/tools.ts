import type { Tool as MCPTool } from '@modelcontextprotocol/client'

import type { MCPToolConnector, MCPToolSession } from '@/app/integrations/mcp/tools'
import type { MCPConnection } from '@/app/integrations/mcp/types'

export function mcpConnection(name: string, url = `https://${name}.example/mcp`): MCPConnection {
  return {
    id: `mcp-${name}`,
    name,
    enabled: true,
    transport: { type: 'streamable-http', url },
    authentication: { type: 'none' }
  }
}

export const SEARCH_TOOL: MCPTool = {
  name: 'search',
  description: 'Search issues',
  inputSchema: { type: 'object', properties: { query: { type: 'string' } } }
}

/**
 * A connector whose servers each offer `tools`, recording what it opens, closes, and calls. A
 * server named in `failing` cannot be reached.
 */
export function fakeMCPConnector(failing = new Set<string>(), tools: MCPTool[] = [SEARCH_TOOL]) {
  const opened: string[] = []
  const closed: string[] = []
  const calls: { server: string; url: string; name: string; input: unknown }[] = []
  const connect: MCPToolConnector = async (target) => {
    if (failing.has(target.name)) throw new Error('unreachable')
    opened.push(target.transport.url)
    const session: MCPToolSession = {
      listTools: async () => tools,
      callTool: async (name, input) => {
        calls.push({ server: target.name, url: target.transport.url, name, input })
        return { content: [{ type: 'text', text: `${target.name} found 2` }] }
      },
      close: async () => {
        closed.push(target.transport.url)
      }
    }
    return session
  }
  return { connect, opened, closed, calls }
}
