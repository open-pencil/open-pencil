/** The app's side of tool calls: the RPC envelope, and the document and page a call targets. */
import * as v from 'valibot'

/** Sends the app a command; an aborted `signal` cancels it there. */
export type RPCSender = (body: Record<string, unknown>, signal?: AbortSignal) => Promise<unknown>

/**
 * The document and page a call targets when not the active ones, and the name its agent shows
 * under. Every document tool takes them, so they carry no description: their names say it,
 * list_documents gives the IDs, and the server's instructions say what a name is for.
 */
export const automationTargetSchema = {
  document_id: v.optional(v.string()),
  page_id: v.optional(v.string()),
  agent_name: v.optional(v.string())
}

/** The name alone, for the tools that work on no document: every tool takes it. */
export const agentNameSchema = { agent_name: automationTargetSchema.agent_name }

export function splitAutomationTarget(args: Record<string, unknown>): {
  target: { document_id?: string; page_id?: string }
  args: Record<string, unknown>
} {
  // The name goes with the call's session, not to the tool.
  const { document_id, page_id, agent_name: _name, ...rest } = args
  const target: { document_id?: string; page_id?: string } = {}
  if (typeof document_id === 'string') target.document_id = document_id
  if (typeof page_id === 'string') target.page_id = page_id
  return { target, args: rest }
}

export type RPCResponse = { ok?: boolean; result?: unknown; target?: unknown; error?: string }

export async function sendCommand(
  sendRPC: RPCSender,
  command: string,
  args: Record<string, unknown>
): Promise<RPCResponse> {
  const res = (await sendRPC({ command, args })) as RPCResponse
  if (res.ok === false) throw new Error(res.error)
  return res
}

export function withTarget<T extends object>(body: T, res: RPCResponse): T & { target?: unknown } {
  return res.target ? { ...body, target: res.target } : body
}
