import { ALL_TOOLS, toolDeadline } from '@open-pencil/core/tools'
import { isRecord } from '@open-pencil/std/records'
import { SECOND_MS } from '@open-pencil/std/timing'

/**
 * How long each layer of a tool call waits. Each caller waits a little longer than what it calls,
 * so the innermost timeout answers first and the error says which layer gave up.
 */

/** How long the MCP server waits for an app to connect before a call that needs one fails. */
export const APP_WAIT_DEADLINE_MS = 10 * SECOND_MS
/** How long the app may take to answer one call it runs, such as a render or an export. */
export const APP_RPC_DEADLINE_MS = 20 * SECOND_MS
/** How long the server may take to answer a call over HTTP: waiting for the app, then its answer. */
export const SERVER_RPC_DEADLINE_MS = APP_WAIT_DEADLINE_MS + APP_RPC_DEADLINE_MS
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

/** How long the app may take to answer a request: the tool's own limit when it sets a longer one. */
export function appRPCDeadline(body: Record<string, unknown>): number {
  const tool = requestedTool(body)
  const own = tool === undefined ? undefined : TOOL_DEADLINES.get(tool)
  return Math.max(APP_RPC_DEADLINE_MS, own ?? 0)
}

/** `SERVER_RPC_DEADLINE_MS` for a request, with the tool's own limit in place of the app's. */
export function serverRPCDeadline(body: Record<string, unknown>): number {
  return APP_WAIT_DEADLINE_MS + appRPCDeadline(body)
}

/** `CLIENT_RPC_DEADLINE_MS` for a request, with the tool's own limit in place of the app's. */
export function clientRPCDeadline(body: Record<string, unknown>): number {
  return serverRPCDeadline(body) + CLIENT_RPC_MARGIN_MS
}
