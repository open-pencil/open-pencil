import type { CallToolResult, Tool as MCPTool } from '@modelcontextprotocol/client'
import { dynamicTool, jsonSchema } from 'ai'
import type { JSONSchema7, JSONValue, ToolResultPart, ToolSet } from 'ai'
import { compact, isEqual } from 'es-toolkit'

import { IS_TAURI } from '@open-pencil/core/constants'
import { isRecord } from '@open-pencil/std/records'
import { DEADLINE_MS, withDeadline } from '@open-pencil/std/timing'

import { describeDiagnosticError, recordMCPConnectionFailure } from '@/app/diagnostics'
import { tauriFetch } from '@/app/tauri/http'

import { mcpConnectionHeaders } from './headers'
import type { MCPConnection, MCPConnectionID } from './types'

/** Providers take tool names of at most 64 letters, digits, `_` and `-`. */
const TOOL_NAME_LIMIT = 64
/** The most of a tool's name its server's part takes, so a long connection name leaves room. */
const SERVER_PART_LIMIT = 24
const CLIENT_INFO = { name: 'OpenPencil', version: '1.0.0' }

/** One open session with an outside MCP server. */
export interface MCPToolSession {
  listTools(signal?: AbortSignal): Promise<MCPTool[]>
  callTool(name: string, input: unknown, signal?: AbortSignal): Promise<CallToolResult>
  close(): Promise<void>
}

export type MCPToolConnector = (
  connection: MCPConnection,
  signal?: AbortSignal
) => Promise<MCPToolSession>

/** The tools of a chat's outside MCP connections, for the built-in agent. */
export interface MCPToolSource {
  /**
   * The enabled connections' tools, read again for each message. A connection keeps its session
   * while its settings stay the same; one that cannot be reached in time, or before `signal`
   * aborts, is left out.
   */
  tools(signal?: AbortSignal): Promise<ToolSet>
  close(): Promise<void>
}

function serverSlug(name: string): string {
  return (
    name
      .toLowerCase()
      .replace(/[^a-z0-9]+/g, '-')
      .slice(0, SERVER_PART_LIMIT)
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

/** `name`, or with a number at its end when a tool of the same server already has it. */
function uniqueName(name: string, taken: ToolSet): string {
  let unique = name
  for (let count = 2; unique in taken; count++) {
    const suffix = `_${count}`
    unique = `${name.slice(0, TOOL_NAME_LIMIT - suffix.length)}${suffix}`
  }
  return unique
}

/**
 * The connection each waiting call was asked for, by call: an approval is for the server the
 * person was asked about, and a call whose connection changed since is refused, not sent on.
 */
const askedFor = new Map<string, MCPConnection>()

/** A server's tools as the model's: each call waits for the person to allow it. */
export function mcpTools(
  connection: MCPConnection,
  tools: MCPTool[],
  session: MCPToolSession
): ToolSet {
  const result: ToolSet = {}
  for (const tool of tools) {
    const name = uniqueName(mcpToolName(connection.name, tool.name), result)
    result[name] = dynamicTool({
      description: tool.description ?? tool.title ?? tool.name,
      inputSchema: jsonSchema(tool.inputSchema as JSONSchema7),
      needsApproval: (_input, { toolCallId }) => {
        askedFor.set(toolCallId, connection)
        return true
      },
      execute: async (input, { toolCallId, abortSignal }) => {
        const asked = askedFor.get(toolCallId)
        askedFor.delete(toolCallId)
        if (!asked || !isEqual(asked, connection)) {
          throw new Error(
            `The ${connection.name} connection is not the one this call was allowed for, as it changed since, so the call was not sent. Call the tool again to ask the person.`
          )
        }
        return session.callTool(tool.name, input, abortSignal)
      },
      toModelOutput: ({ output }) => mcpModelOutput(output as CallToolResult)
    })
  }
  return result
}

/**
 * Connects over Streamable HTTP; the desktop app sends the requests itself, free of CORS. Each
 * request reads the token again, so one replaced in Settings applies to the session at once.
 */
export const connectMCPTools: MCPToolConnector = async (connection, signal) => {
  const { Client, StreamableHTTPClientTransport } = await import('@modelcontextprotocol/client')
  const send = IS_TAURI ? tauriFetch : fetch
  const client = new Client(CLIENT_INFO)
  await client.connect(
    new StreamableHTTPClientTransport(new URL(connection.transport.url), {
      fetch: async (url, init) => {
        const headers = new Headers(init?.headers)
        for (const [name, value] of Object.entries(await mcpConnectionHeaders(connection))) {
          headers.set(name, value)
        }
        return send(url, { ...init, headers })
      }
    }),
    { signal }
  )
  return {
    listTools: async (listSignal) =>
      (await client.listTools(undefined, { signal: listSignal })).tools,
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

  function sessionFor(connection: MCPConnection, signal: AbortSignal): Promise<MCPToolSession> {
    const open = sessions.get(connection.id)
    if (open && isEqual(open.connection, connection)) return open.session
    if (open) closeSession(open)
    const session = connect(connection, signal)
    sessions.set(connection.id, { connection, session })
    return session
  }

  async function toolsOf(connection: MCPConnection, signal?: AbortSignal): Promise<ToolSet> {
    try {
      // A server that does not answer must not hold the reply, nor keep Stop from ending it.
      return await withDeadline(
        DEADLINE_MS.request,
        async (bounded) => {
          const session = await sessionFor(connection, bounded)
          return mcpTools(connection, await session.listTools(bounded), session)
        },
        signal
      )
    } catch (error) {
      // The next message connects again, as the server may be back by then.
      const open = sessions.get(connection.id)
      if (open) closeSession(open)
      sessions.delete(connection.id)
      if (!signal?.aborted) {
        recordMCPConnectionFailure({ operation: 'connect', ...describeDiagnosticError(error) })
      }
      return {}
    }
  }

  return {
    async tools(signal) {
      const enabled = connections()
      const ids = new Set(enabled.map((connection) => connection.id))
      for (const [id, open] of sessions) {
        if (ids.has(id)) continue
        closeSession(open)
        sessions.delete(id)
      }
      const sets = await Promise.all(enabled.map((connection) => toolsOf(connection, signal)))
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
