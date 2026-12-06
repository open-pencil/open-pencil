import type { CallToolResult, Tool as MCPTool } from '@modelcontextprotocol/client'
import { dynamicTool, jsonSchema } from 'ai'
import type { JSONSchema7, JSONValue, ToolResultPart, ToolSet } from 'ai'
import { compact, isEqual } from 'es-toolkit'

import { IS_TAURI } from '@open-pencil/core/constants'
import { isRecord } from '@open-pencil/std/records'

import { describeDiagnosticError, recordMCPConnectionFailure } from '@/app/diagnostics'
import { tauriFetch } from '@/app/tauri/http'

import { mcpConnectionHeaders } from './headers'
import type { MCPConnection, MCPConnectionID } from './types'

/** Providers take tool names of at most 64 letters, digits, `_` and `-`. */
const TOOL_NAME_LIMIT = 64
const CLIENT_INFO = { name: 'OpenPencil', version: '1.0.0' }

/** One open session with an outside MCP server. */
export interface MCPToolSession {
  listTools(): Promise<MCPTool[]>
  callTool(name: string, input: unknown, signal?: AbortSignal): Promise<CallToolResult>
  close(): Promise<void>
}

export type MCPToolConnector = (connection: MCPConnection) => Promise<MCPToolSession>

/** The tools of a chat's outside MCP connections, for the built-in agent. */
export interface MCPToolSource {
  /**
   * The enabled connections' tools, read again for each message. A connection keeps its session
   * while its settings stay the same; one that cannot be reached is left out.
   */
  tools(): Promise<ToolSet>
  close(): Promise<void>
}

function serverSlug(name: string): string {
  return (
    name
      .toLowerCase()
      .replace(/[^a-z0-9]+/g, '-')
      .replace(/^-+|-+$/g, '') || 'server'
  )
}

/**
 * The name the model calls a server's tool by, as coding agents name them: `mcp__<server>__<tool>`.
 * The server part holds no `_`, so the chat finds where the tool's own name starts.
 */
export function mcpToolName(server: string, tool: string): string {
  const name = tool.replace(/[^A-Za-z0-9_-]/g, '_')
  return `mcp__${serverSlug(server)}__${name}`.slice(0, TOOL_NAME_LIMIT)
}

function contentText(block: CallToolResult['content'][number]): string | null {
  switch (block.type) {
    case 'text':
      return block.text
    case 'resource':
      return 'text' in block.resource ? block.resource.text : `Resource ${block.resource.uri}`
    case 'resource_link':
      return `Resource ${block.uri}`
    default:
      return null
  }
}

/** What the model reads of a tool's result: its text and images, or its error. */
export function mcpModelOutput(result: CallToolResult): ToolResultPart['output'] {
  if (result.isError) {
    const text = compact(result.content.map(contentText)).join('\n')
    return { type: 'error-text', value: text || 'The tool failed.' }
  }
  if (result.content.length === 0 && result.structuredContent !== undefined) {
    return { type: 'json', value: result.structuredContent as JSONValue }
  }
  const value = result.content.flatMap(
    (block): Extract<ToolResultPart['output'], { type: 'content' }>['value'] => {
      if (block.type === 'image') {
        return [
          {
            type: 'file',
            mediaType: block.mimeType,
            data: { type: 'data', data: block.data }
          }
        ]
      }
      const text = contentText(block)
      return text === null ? [] : [{ type: 'text', text }]
    }
  )
  return { type: 'content', value }
}

/** A server's tools as the model's: each call waits for the person to allow it. */
export function mcpTools(server: string, tools: MCPTool[], session: MCPToolSession): ToolSet {
  const result: ToolSet = {}
  for (const tool of tools) {
    const name = mcpToolName(server, tool.name)
    if (name in result) continue
    result[name] = dynamicTool({
      description: tool.description ?? tool.title ?? tool.name,
      inputSchema: jsonSchema(tool.inputSchema as JSONSchema7),
      needsApproval: true,
      execute: (input, { abortSignal }) => session.callTool(tool.name, input, abortSignal),
      toModelOutput: ({ output }) => mcpModelOutput(output as CallToolResult)
    })
  }
  return result
}

/** Connects over Streamable HTTP; the desktop app sends the requests itself, free of CORS. */
export const connectMCPTools: MCPToolConnector = async (connection) => {
  const { Client, StreamableHTTPClientTransport } = await import('@modelcontextprotocol/client')
  const headers = await mcpConnectionHeaders(connection)
  const client = new Client(CLIENT_INFO)
  await client.connect(
    new StreamableHTTPClientTransport(new URL(connection.transport.url), {
      requestInit: { headers },
      ...(IS_TAURI && { fetch: tauriFetch })
    })
  )
  return {
    listTools: async () => (await client.listTools()).tools,
    callTool: (name, input, signal) =>
      client.callTool({ name, arguments: isRecord(input) ? input : {} }, { signal }),
    close: () => client.close()
  }
}

type OpenSession = { connection: MCPConnection; session: Promise<MCPToolSession> }

export function createMCPToolSource(
  connections: () => readonly MCPConnection[],
  connect: MCPToolConnector = connectMCPTools
): MCPToolSource {
  const sessions = new Map<MCPConnectionID, OpenSession>()

  function closeSession(open: OpenSession): void {
    void open.session.then((session) => session.close()).catch(() => undefined)
  }

  function sessionFor(connection: MCPConnection): Promise<MCPToolSession> {
    const open = sessions.get(connection.id)
    if (open && isEqual(open.connection, connection)) return open.session
    if (open) closeSession(open)
    const session = connect(connection)
    sessions.set(connection.id, { connection, session })
    return session
  }

  async function toolsOf(connection: MCPConnection): Promise<ToolSet> {
    try {
      const session = await sessionFor(connection)
      return mcpTools(connection.name, await session.listTools(), session)
    } catch (error) {
      // The next message connects again, as the server may be back by then.
      const open = sessions.get(connection.id)
      if (open) closeSession(open)
      sessions.delete(connection.id)
      recordMCPConnectionFailure({ operation: 'connect', ...describeDiagnosticError(error) })
      return {}
    }
  }

  return {
    async tools() {
      const enabled = connections()
      const ids = new Set(enabled.map((connection) => connection.id))
      for (const [id, open] of sessions) {
        if (ids.has(id)) continue
        closeSession(open)
        sessions.delete(id)
      }
      const sets = await Promise.all(enabled.map(toolsOf))
      // A name two connections share goes to the first, as the settings list them.
      return sets.reduce<ToolSet>((all, set) => ({ ...set, ...all }), {})
    },
    async close() {
      const open = [...sessions.values()]
      sessions.clear()
      await Promise.allSettled(open.map((entry) => entry.session.then((s) => s.close())))
    }
  }
}
