import { ALL_TOOLS, SLOW_TOOL_DEADLINE_MS, toolDeadline } from '@open-pencil/core/tools'
import { isRecord } from '@open-pencil/std/records'
import { MINUTE_MS, SECOND_MS } from '@open-pencil/std/timing'

import { asksAboutFiles } from '#mcp/consent'

/**
 * How long each layer of a tool call waits. Each caller waits a little longer than what it calls,
 * so the innermost timeout answers first and the error says which layer gave up.
 */

/** How long the MCP server waits for an app to connect before a call that needs one fails. */
export const APP_WAIT_DEADLINE_MS = 10 * SECOND_MS
/**
 * How long the app may take to run one call, such as a render or an export. An edit has this long
 * to get ready, as loading its page and fonts, and again to run once its turn comes.
 */
export const APP_RPC_DEADLINE_MS = 20 * SECOND_MS
/**
 * How long an edit may wait for its turn at a document. Agents' edits to one document run one at
 * a time, each within its own deadline, so with several agents at work an edit waits while the
 * others ahead of it run.
 */
export const APP_TURN_DEADLINE_MS = 5 * MINUTE_MS
/**
 * How long the server may take to answer a call over HTTP that does not edit: waiting for the app,
 * then its answer.
 */
export const SERVER_RPC_DEADLINE_MS = APP_WAIT_DEADLINE_MS + APP_RPC_DEADLINE_MS
/**
 * How long a person may take to answer whether a tool may use a file. The prompt itself waits for
 * them; this only keeps a client from waiting forever on a prompt nobody sees.
 */
export const PERSON_WAIT_DEADLINE_MS = 10 * MINUTE_MS
/** How much longer a client waits than the server, so the server's answer arrives first. */
const CLIENT_RPC_MARGIN_MS = 5 * SECOND_MS
/** How long a client of the server, such as the stdio bridge or the CLI, waits for a call in all. */
export const CLIENT_RPC_DEADLINE_MS = SERVER_RPC_DEADLINE_MS + CLIENT_RPC_MARGIN_MS

/** The tools that set their own limit, as waiting on a model or rendering a page does. */
const TOOL_DEADLINES = new Map(
  ALL_TOOLS.flatMap((def) => {
    const deadline = toolDeadline(def)
    return deadline === undefined ? [] : [[def.name, deadline] as const]
  })
)

/**
 * How long the app may take to open a design file. A large file can take longer than
 * `APP_RPC_DEADLINE_MS` to read and render, as opening it from the app has no limit.
 */
export const DOCUMENT_OPEN_DEADLINE_MS = SLOW_TOOL_DEADLINE_MS

/** The tools that edit the document, and so take turns with other agents' edits to it. */
const EDITING_TOOLS = new Set(ALL_TOOLS.filter((def) => def.mutates).map((def) => def.name))

/** The tool a request runs, when it is a tool call. */
function requestedTool(body: Record<string, unknown>): string | undefined {
  if (body.method !== 'tools/call' && body.command !== 'tool') return undefined
  const call = body.method === 'tools/call' ? body.params : body.args
  if (!isRecord(call) || typeof call.name !== 'string') return undefined
  if (
    call.name === 'call_mcp_tool' &&
    isRecord(call.arguments) &&
    typeof call.arguments.toolName === 'string'
  )
    return call.arguments.toolName
  return call.name
}

/**
 * How long the app may take to answer a request: the tool's own limit when it sets a longer one,
 * and time to read and render a file when the request opens one.
 */
export function appRPCDeadline(body: Record<string, unknown>): number {
  const tool = requestedTool(body)
  const own = tool === undefined ? undefined : TOOL_DEADLINES.get(tool)
  const opens = body.command === 'open_document' || tool === 'open_document'
  return Math.max(APP_RPC_DEADLINE_MS, own ?? 0, opens ? DOCUMENT_OPEN_DEADLINE_MS : 0)
}

/** Whether a request edits the document, as an editing tool or a script does, and so takes a turn. */
function takesTurn(body: Record<string, unknown>): boolean {
  if (body.command === 'eval') return true
  const tool = requestedTool(body)
  return tool !== undefined && EDITING_TOOLS.has(tool)
}

/**
 * `SERVER_RPC_DEADLINE_MS` for a request, with the tool's own limit in place of the app's, time for
 * an edit to get ready and wait for its turn before it runs, and time for the person when the call
 * may ask them about a file.
 */
export function serverRPCDeadline(body: Record<string, unknown>): number {
  const run = appRPCDeadline(body)
  const turn = takesTurn(body) ? run + APP_TURN_DEADLINE_MS : 0
  return APP_WAIT_DEADLINE_MS + turn + run + personWait(body)
}

/**
 * The time a person may spend answering about a file: only an MCP tool call asks, since the
 * server's consent covers MCP clients and not the app's own commands.
 */
function personWait(body: Record<string, unknown>): number {
  const tool = body.method === 'tools/call' ? requestedTool(body) : undefined
  return tool !== undefined && asksAboutFiles(tool) ? PERSON_WAIT_DEADLINE_MS : 0
}

/** `CLIENT_RPC_DEADLINE_MS` for a request, with the tool's own limit in place of the app's. */
export function clientRPCDeadline(body: Record<string, unknown>): number {
  return serverRPCDeadline(body) + CLIENT_RPC_MARGIN_MS
}
