import type {
  CallToolResult,
  OAuthClientProvider,
  Tool as MCPTool
} from '@modelcontextprotocol/client'
import { dynamicTool, jsonSchema } from 'ai'
import type { JSONSchema7, JSONValue, ModelMessage, ToolResultPart, ToolSet } from 'ai'
import { compact, isEqual } from 'es-toolkit'

import { errorMessage } from '@open-pencil/std/errors'
import { isRecord } from '@open-pencil/std/records'
import { compareCodeUnits } from '@open-pencil/std/strings'
import { DEADLINE_MS, withDeadline } from '@open-pencil/std/timing'

import { describeDiagnosticError, recordMCPConnectionFailure } from '@/app/diagnostics'

import { loadMCPClient, mcpFetch, mcpOAuthFetch } from './client'
import { mcpConnectionHeaders } from './headers'
import { connectionSignIn, type MCPSavedSignIn } from './oauth/session'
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

/** `name`, or with a number at its end when `taken` already has it. */
function uniqueName(
  name: string,
  taken: { has(name: string): boolean },
  limit: number,
  separator: string
): string {
  let unique = name
  for (let count = 2; taken.has(unique); count++) {
    const suffix = `${separator}${count}`
    unique = `${name.slice(0, limit - suffix.length)}${suffix}`
  }
  return unique
}

/**
 * Each connection's part of its tools' names, kept apart when two names start alike: the later in
 * the settings gets a number. Holds no `_`, so the chat finds where the tool's own name starts.
 */
export function mcpServerParts(
  connections: readonly MCPConnection[]
): Map<MCPConnectionID, string> {
  const parts = new Map<MCPConnectionID, string>()
  const taken = new Set<string>()
  for (const connection of connections) {
    const part = uniqueName(serverSlug(connection.name), taken, SERVER_PART_LIMIT, '-')
    taken.add(part)
    parts.set(connection.id, part)
  }
  return parts
}

/**
 * The name the model calls a server's tool by, as coding agents name them: `mcp__<server>__<tool>`,
 * with `server` from `mcpServerParts`.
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

/**
 * A call to an outside tool that did not go through, whose message the model and the person read
 * as the call's result; the reply goes on.
 */
export class MCPToolError extends Error {
  override name = 'MCPToolError'
}

/** What a waiting call was asked for: the connection and that server's own name for the tool. */
type AskedCall = { connection: MCPConnection; tool: string }

/**
 * What each waiting call was asked for, by conversation and then call, as providers number calls
 * within a reply; `null` for a call asked before OpenPencil last started, which nothing ties to
 * what the person was shown. An allowed call runs only when its name still means the same tool on
 * the same connection, and is refused otherwise. It outlives the chat, which a reopened
 * conversation makes anew.
 */
const askedFor = new Map<string, Map<string, AskedCall | null>>()

/** The waiting calls of `conversation`, by call ID. */
function askedIn(conversation: string): Map<string, AskedCall | null> {
  const known = askedFor.get(conversation)
  if (known) return known
  const calls = new Map<string, AskedCall | null>()
  askedFor.set(conversation, calls)
  return calls
}

/**
 * Whether `messages` hold the call still waiting for its result, as when the agent checks an
 * answered one again. A finished call of an earlier reply has its result, a denied one included,
 * so a provider that numbers calls anew in each reply is asked about its new call.
 */
function awaitsCall(messages: readonly ModelMessage[], toolCallId: string): boolean {
  let waiting = 0
  for (const message of messages) {
    if (!Array.isArray(message.content)) continue
    for (const part of message.content) {
      if (!('toolCallId' in part) || part.toolCallId !== toolCallId) continue
      if (part.type === 'tool-call') waiting++
      else if (part.type === 'tool-result') waiting--
    }
  }
  return waiting > 0
}

/**
 * A server's tools as the model's: each call waits for the person to allow it. `server` is the
 * connection's part of the names (`mcpServerParts`); tools are named in the order of their own
 * names, so the server listing them in another order names them the same.
 */
export function mcpTools(
  connection: MCPConnection,
  tools: readonly MCPTool[],
  session: MCPToolSession,
  server = serverSlug(connection.name),
  conversation = ''
): ToolSet {
  const result: ToolSet = {}
  const taken = { has: (name: string) => name in result }
  const ordered = tools.toSorted((a, b) => compareCodeUnits(a.name, b.name))
  const calls = askedIn(conversation)
  for (const tool of ordered) {
    const name = uniqueName(mcpToolName(server, tool.name), taken, TOOL_NAME_LIMIT, '_')
    const asked: AskedCall = { connection, tool: tool.name }
    result[name] = dynamicTool({
      description: tool.description ?? tool.title ?? tool.name,
      inputSchema: jsonSchema(tool.inputSchema as JSONSchema7),
      // Asked when the model calls the tool, and again once the person answered: the first ask
      // is what they were shown, so a later one never replaces it. A new call replaces what a
      // denied call that had its ID left behind.
      needsApproval: (_input, { toolCallId, messages }) => {
        if (!awaitsCall(messages, toolCallId)) calls.set(toolCallId, asked)
        else if (!calls.has(toolCallId)) calls.set(toolCallId, null)
        return true
      },
      execute: async (input, { toolCallId, abortSignal }) => {
        const shown = calls.get(toolCallId)
        calls.delete(toolCallId)
        if (!shown || !isEqual(shown, asked)) {
          throw new MCPToolError(
            `OpenPencil cannot confirm that ${name} on the ${connection.name} connection is what this call was allowed for, as the connection or its tools changed since or OpenPencil restarted, so the call was not sent. Call the tool again to ask the person.`
          )
        }
        try {
          return await session.callTool(tool.name, input, abortSignal)
        } catch (error) {
          if (abortSignal?.aborted) throw error
          throw new MCPToolError(
            `${connection.name} did not answer the call to ${tool.name}: ${errorMessage(error)}`,
            { cause: error }
          )
        }
      },
      toModelOutput: ({ output }) => mcpModelOutput(output as CallToolResult)
    })
  }
  return result
}

export type MCPSessionOptions = {
  /**
   * Tells the server to end the session on close, waiting at most this long before closing anyway.
   * Only for a session whose token cannot change: the request reads `headers` again, so a chat
   * session would send its connection's current token, which may belong to another URL by then.
   */
  endSessionWithinMs?: number
  /** Signs the session's requests in with OAuth, refreshing its token when the server refuses it. */
  authProvider?: OAuthClientProvider | MCPSavedSignIn
}

/**
 * Opens a session with the server at `url` over Streamable HTTP; the desktop app sends the requests
 * itself, free of CORS. `headers` is read again for each request.
 */
export async function openMCPSession(
  url: string,
  headers: () => Promise<Record<string, string>>,
  signal?: AbortSignal,
  { endSessionWithinMs, authProvider }: MCPSessionOptions = {}
): Promise<MCPToolSession> {
  const { Client, StreamableHTTPClientTransport } = await loadMCPClient()
  const client = new Client(CLIENT_INFO)
  const send = authProvider ? mcpOAuthFetch(url) : mcpFetch
  // Requests overlap, and a refresh or a new sign-in may come between them, so each refusal is
  // told with the token its own request carried.
  const sentWith = new WeakMap<Response, string>()
  const transport = new StreamableHTTPClientTransport(new URL(url), {
    authProvider:
      authProvider && 'refresh' in authProvider
        ? {
            token: () => authProvider.token(),
            onUnauthorized: ({ response }) =>
              authProvider.refresh({ answer: response, token: sentWith.get(response) })
          }
        : authProvider,
    fetch: async (target, init) => {
      const sent = new Headers(init?.headers)
      for (const [name, value] of Object.entries(await headers())) sent.set(name, value)
      const response = await send(target, { ...init, headers: sent })
      const token = sent.get('Authorization')?.replace(/^Bearer /, '')
      if (token) sentWith.set(response, token)
      return response
    }
  })
  // The SDK sends `notifications/initialized` without the signal, so an abort alone can leave
  // `connect` and its request pending; closing the client cancels them.
  const closeClient = () => void client.close().catch(() => undefined)
  signal?.addEventListener('abort', closeClient, { once: true })
  try {
    await client.connect(transport, { signal })
  } catch (error) {
    closeClient()
    throw error
  } finally {
    signal?.removeEventListener('abort', closeClient)
  }
  return {
    listTools: async (listSignal) =>
      (await client.listTools(undefined, { signal: listSignal })).tools,
    callTool: (name, input, signal) =>
      client.callTool({ name, arguments: isRecord(input) ? input : {} }, { signal }),
    async close() {
      if (endSessionWithinMs !== undefined) {
        // Closing the client aborts a termination the server is still holding open.
        await withDeadline(endSessionWithinMs, () => transport.terminateSession()).catch(
          () => undefined
        )
      }
      await client.close()
    }
  }
}

/**
 * Each request reads the bearer token again, so one replaced in Settings applies to the session at
 * once; an OAuth connection's session reads its sign-in from the credential store the same way.
 */
export const connectMCPTools: MCPToolConnector = (connection, signal) =>
  openMCPSession(connection.transport.url, () => mcpConnectionHeaders(connection), signal, {
    authProvider: connectionSignIn(connection)
  })

type OpenSession = { connection: MCPConnection; session: Promise<MCPToolSession> }

/**
 * The outside tools of one conversation's chat; `conversation` keeps its calls' approvals apart
 * from another chat's, and stays the same when the chat rebuilds its transport.
 */
export function createMCPToolSource(
  connections: () => readonly MCPConnection[],
  connect: MCPToolConnector = connectMCPTools,
  conversation = ''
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

  async function toolsOf(
    connection: MCPConnection,
    server: string,
    signal?: AbortSignal
  ): Promise<ToolSet> {
    try {
      // A server that does not answer must not hold the reply, nor keep Stop from ending it.
      return await withDeadline(
        DEADLINE_MS.request,
        async (bounded) => {
          const session = await sessionFor(connection, bounded)
          return mcpTools(
            connection,
            await session.listTools(bounded),
            session,
            server,
            conversation
          )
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
      const servers = mcpServerParts(enabled)
      const sets = await Promise.all(
        enabled.map((connection) =>
          toolsOf(connection, servers.get(connection.id) ?? serverSlug(connection.name), signal)
        )
      )
      return sets.reduce<ToolSet>((all, set) => ({ ...all, ...set }), {})
    },
    async close() {
      const open = [...sessions.values()]
      sessions.clear()
      await Promise.allSettled(open.map((entry) => entry.session.then((s) => s.close())))
    }
  }
}
