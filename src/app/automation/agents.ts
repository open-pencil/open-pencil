import * as v from 'valibot'

import { colorToHex } from '@open-pencil/scene-graph/color'
import { createDeferred } from '@open-pencil/std/async'
import { isRecord } from '@open-pencil/std/records'

import type { EditorStore } from '@/app/editor/active-store'
import {
  addAgent,
  agentPlacement,
  localAgentColor,
  type AgentHandle
} from '@/app/presence/registry'
import { MAX_NAME_LENGTH } from '@/app/presence/schema'

/** After this long without a tool call, a session's agent rests and leaves the canvas. */
export const MCP_AGENT_IDLE_MS = 20_000
/** A session that never says goodbye, such as one whose client crashed, is dropped after this. */
export const MCP_AGENT_GONE_MS = 10 * 60_000
const MAX_SESSION_ID = 128
/** Argument and result fields that name the layers a tool works on. */
const NODE_ID_FIELDS = ['id', 'ids', 'node_id', 'node_ids', 'parent_id', 'root_id', 'target_id']
const NODE_LIST_FIELDS = ['results', 'selection', 'nodes']

const agentSessionSchema = v.object({
  session: v.pipe(v.string(), v.minLength(1), v.maxLength(MAX_SESSION_ID)),
  kind: v.picklist(['mcp', 'acp', 'harness']),
  resumes: v.optional(v.pipe(v.string(), v.minLength(1), v.maxLength(MAX_SESSION_ID))),
  client: v.fallback(
    v.optional(v.pipe(v.string(), v.trim(), v.maxLength(MAX_NAME_LENGTH))),
    undefined
  ),
  /** The name the call gave its agent, when several agents share the session. */
  name: v.fallback(
    v.optional(v.pipe(v.string(), v.trim(), v.minLength(1), v.maxLength(MAX_NAME_LENGTH))),
    undefined
  ),
  /** The app chat whose agent made the call, and the call's id in that chat. */
  chat: v.fallback(v.optional(v.pipe(v.string(), v.regex(/^[0-9a-f]{16,64}$/))), undefined),
  call: v.fallback(v.optional(v.pipe(v.string(), v.minLength(1), v.maxLength(128))), undefined)
})

/**
 * The MCP session a tool call came from, as the MCP server forwards it, and for a call made by a
 * subagent of an app chat's agent, that subagent (`withSubagent`).
 */
export type AgentSession = v.InferOutput<typeof agentSessionSchema> & {
  /** The ACP session of the subagent that made the call; the MCP server never sends it. */
  subagent?: string
}

export function readAgentSession(value: unknown): AgentSession | null {
  const result = v.safeParse(agentSessionSchema, value)
  return result.success ? result.output : null
}

interface SessionAgent {
  session: string
  /** The app chat whose agent this shows, when it is an ACP chat's; see `restAgents`. */
  chat: string | undefined
  store: EditorStore
  /** The ACP session of the subagent this agent shows, or undefined for the session's own agent. */
  subagent: string | undefined
  /** The name its calls ask for, which the person may since have changed on the canvas. */
  name: string | undefined
  handle: AgentHandle
  kind: AgentSession['kind']
  /**
   * Which reply its tool calls belong to, drawn from `replyTokens` and renewed when its chat's reply
   * ends, so a call from an earlier reply, or from an agent this one replaced, is ignored.
   */
  replies: number
  idleTimer?: ReturnType<typeof setTimeout>
  goneTimer?: ReturnType<typeof setTimeout>
}

/**
 * Each session's agents: its own in every document it works in, one for each name its calls
 * give, and one for each of its subagents in every document they work in; tool calls name their
 * document.
 */
const sessionAgents = new Set<SessionAgent>()

/** For each app chat, the subagent's ACP session that made each tool call its agent reported. */
const subagentCalls = new Map<string, Map<string, string>>()

/** Counts every agent's replies together, so no two agents, nor two replies, share a token. */
let replyTokens = 0

function findAgent(store: EditorStore, session: AgentSession): SessionAgent | undefined {
  for (const agent of sessionAgents) {
    if (
      agent.session === session.session &&
      agent.store === store &&
      agent.subagent === session.subagent &&
      agent.name === session.name
    ) {
      return agent
    }
  }
  return undefined
}

function sessionAgent(store: EditorStore, session: AgentSession): SessionAgent {
  let agent = findAgent(store, session)
  if (!agent) {
    agent = {
      session: session.session,
      chat: session.chat,
      store,
      subagent: session.subagent,
      name: session.name,
      handle: addAgent(store, session.kind, session.client || undefined, session.name),
      kind: session.kind,
      replies: ++replyTokens
    }
    sessionAgents.add(agent)
  }
  return agent
}

function remove(agent: SessionAgent): void {
  clearTimeout(agent.idleTimer)
  clearTimeout(agent.goneTimer)
  agent.handle.remove()
  sessionAgents.delete(agent)
}

function rest(agent: SessionAgent): void {
  agent.handle.update({ status: 'idle', cursor: undefined, selection: undefined })
}

/** A subagent is done: its agent rests, so following moves on to one still at work, and leaves. */
function leave(agent: SessionAgent): void {
  rest(agent)
  remove(agent)
}

function restartTimers(agent: SessionAgent): void {
  clearTimeout(agent.idleTimer)
  clearTimeout(agent.goneTimer)
  agent.idleTimer = setTimeout(() => rest(agent), MCP_AGENT_IDLE_MS)
  agent.goneTimer = setTimeout(() => remove(agent), MCP_AGENT_GONE_MS)
}

function collectIds(value: unknown, ids: Set<string>): void {
  if (!isRecord(value)) return
  const record = value
  for (const field of NODE_ID_FIELDS) {
    const entry = record[field]
    if (typeof entry === 'string') ids.add(entry)
    else if (Array.isArray(entry)) {
      for (const item of entry) if (typeof item === 'string') ids.add(item)
    }
  }
  for (const field of NODE_LIST_FIELDS) {
    const list = record[field]
    if (!Array.isArray(list)) continue
    for (const item of list) {
      if (isRecord(item) && typeof item.id === 'string') ids.add(item.id)
    }
  }
}

/** The layers a tool call works on: what its arguments name, then what its result names. */
export function touchedNodeIds(store: EditorStore, args: unknown, result: unknown): string[] {
  const ids = new Set<string>()
  collectIds(args, ids)
  collectIds(result, ids)
  return [...ids].filter((id) => {
    const node = store.graph.getNode(id)
    // Pages and the document root are where the agent is, not what it works on.
    return node !== undefined && node.type !== 'CANVAS' && id !== store.graph.rootId
  })
}

/**
 * A session started a tool call on `pageId`: its agent shows it is at work there. Returns the
 * reply the call belongs to, for `agentFinished`.
 */
export function agentStarted(store: EditorStore, session: AgentSession, pageId: string): number {
  const agent = sessionAgent(store, session)
  agent.handle.update({ status: 'thinking', pageId })
  restartTimers(agent)
  return agent.replies
}

/**
 * A session's tool call finished: its agent points at the layers the call read or changed, so
 * people see the context it works with, and edits show as editing.
 */
export function agentFinished(
  store: EditorStore,
  session: AgentSession,
  work: { pageId: string; nodeIds: readonly string[]; edited: boolean; reply: number }
): void {
  const agent = findAgent(store, session)
  // A call that was running when its chat's reply ended lands without bringing the agent back
  // or moving it away from what a later reply works on, and one whose subagent finished has no
  // agent left to show it.
  if (!agent || work.reply !== agent.replies) return
  const placement = agentPlacement(store, work.nodeIds, work.pageId)
  agent.handle.update({
    status: work.edited ? 'editing' : 'thinking',
    pageId: work.pageId,
    ...placement
  })
  restartTimers(agent)
}

/**
 * The app's own ACP or Pi chat ended a reply, finished, stopped, or failed: that chat's agent
 * rests now rather than when its idle timer runs out, and its subagents leave. Only the app's
 * chats send these kinds (`src/app/integrations/mcp`), so no outside MCP client is touched.
 * Each chat names itself with `chat`, so a reply ending leaves other chats' agents at work;
 * without one, every agent of the kind rests.
 */
export function restAgents(kind: Exclude<AgentSession['kind'], 'mcp'>, chat?: string): void {
  for (const agent of sessionAgents) {
    if (agent.kind !== kind || (chat !== undefined && agent.chat !== chat)) continue
    if (agent.subagent) {
      leave(agent)
      continue
    }
    clearTimeout(agent.idleTimer)
    agent.replies = ++replyTokens
    rest(agent)
  }
  // What the reply's updates said about its subagents ends with it.
  if (kind !== 'acp') return
  if (chat === undefined) subagentCalls.clear()
  else subagentCalls.delete(chat)
}

/**
 * An app chat's agent reported a tool call over ACP: the session of the subagent that made it, if
 * one did, and whether it ended (`src/app/ai/agents/acp/subagents.ts`). An ended call is forgotten.
 */
export function noteToolCall(
  chat: string,
  call: { id: string; subagent?: string; ended: boolean }
): void {
  if (call.ended) {
    subagentCalls.get(chat)?.delete(call.id)
  } else if (call.subagent) {
    const calls = subagentCalls.get(chat) ?? new Map<string, string>()
    calls.set(call.id, call.subagent)
    subagentCalls.set(chat, calls)
  }
}

/**
 * An app chat's agent says its subagent `subagent`, an ACP session, finished its work: the
 * subagent's agent leaves and the calls it made are forgotten, so a late one shows as the chat's
 * own agent. Given more work, the subagent comes back as a new agent with its next call.
 */
export function subagentFinished(chat: string, subagent: string): void {
  const calls = subagentCalls.get(chat)
  // Deleting entries while iterating a Map is safe: visited ones stay visited.
  if (calls) for (const [id, owner] of calls) if (owner === subagent) calls.delete(id)
  for (const agent of sessionAgents) {
    if (agent.chat === chat && agent.subagent === subagent) leave(agent)
  }
}

/** The agent a subagent shows as on the canvas: its presence id, callsign, and color. */
export interface SubagentAgent {
  id: string
  name: string
  /** As a hex color, such as `#3B82F6`. */
  color: string
}

/**
 * The agent the subagent working in the ACP session `subagent` shows as in the document `store`,
 * once one of its calls reached it, or null: a subagent that never touches it has none there.
 */
export function subagentAgent(store: EditorStore, subagent: string): SubagentAgent | null {
  for (const agent of sessionAgents) {
    if (agent.store !== store || agent.subagent !== subagent) continue
    const { id, name } = agent.handle
    return { id, name, color: colorToHex(localAgentColor(agent.store, id)) }
  }
  return null
}

/**
 * `session` with the subagent that made its call, when its chat's ACP updates already named it.
 * A call that reaches OpenPencil before its update stays with the session's own agent: a tool
 * call never waits for the update.
 */
export function withSubagent(session: AgentSession): AgentSession {
  const subagent =
    session.chat && session.call ? subagentCalls.get(session.chat)?.get(session.call) : undefined
  return subagent ? { ...session, subagent } : session
}

/** App chats waiting for their agent to open its MCP session, by chat id. */
const waitingChats = new Map<string, () => void>()

/**
 * Waits for the agent of the app chat `chat` to open its MCP session, which the server reports
 * when the agent's initialize succeeds. Start watching before the agent starts its session.
 */
export function watchChatAgent(chat: string): { connected: Promise<void>; stop: () => void } {
  const deferred = createDeferred<undefined>()
  waitingChats.set(chat, () => deferred.resolve(undefined))
  return { connected: deferred.promise, stop: () => waitingChats.delete(chat) }
}

/** The MCP server says an agent opened a session; the ACP chat waiting for it may go on. */
export function agentSessionOpened(args: unknown): void {
  if (!isRecord(args) || args.kind !== 'acp') return
  const { chat } = args
  if (typeof chat !== 'string') return
  waitingChats.get(chat)?.()
  waitingChats.delete(chat)
}

/** A session ended or lost its connection: its agents leave every document. */
export function endAgentSession(sessionId: string): void {
  // Removing entries while iterating a Set is safe: visited ones stay visited.
  for (const agent of sessionAgents) if (agent.session === sessionId) remove(agent)
}
