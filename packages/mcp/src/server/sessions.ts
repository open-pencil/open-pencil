import { randomUUID } from 'node:crypto'

import {
  isInitializeRequest,
  isJSONRPCRequest,
  isJSONRPCResultResponse,
  McpServer,
  WebStandardStreamableHTTPServerTransport
} from '@modelcontextprotocol/server'
import { withTimeout } from 'es-toolkit/promise'

import {
  MCP_AGENT_HEADER,
  MCP_DEFERS_TOOLS_HEADER,
  MCP_CHAT_HEADER,
  MCP_RESUMES_HEADER
} from '@open-pencil/core/constants'
import { errorMessage } from '@open-pencil/std/errors'
import { MINUTE_MS } from '@open-pencil/std/timing'

import { MCP_SERVER_INSTRUCTIONS } from '#mcp/instructions'
import type { MCPRoots } from '#mcp/root'
import { createPendingRequests } from '#mcp/server/pending-requests'
import type { RegisteredTools } from '#mcp/tool/availability'
import { resolveSafePath } from '#mcp/tool/output'
import { parseDisabledTools } from '#mcp/tool/policy'
import { MCP_AGENT_KINDS, type MCPAgentSession, type MCPToolSettled } from '#mcp/tool/registration'

export type MCPTransport = {
  handleRequest: (request: Request) => Promise<Response>
  close: () => Promise<void>
}

type MCPSession = {
  transport: MCPTransport
  server: McpServer
  requests: ReturnType<typeof createPendingRequests>
  lastSeen: number
  activeRequests: number
  initialized: boolean
  agent: MCPAgentSession
  /** The session's tools, when registering gave a way to ask the app again what it can run. */
  tools?: RegisteredTools
}

/** Who opens a session, as its first request's headers say. */
export type MCPSessionOpener = Omit<MCPAgentSession, 'id'> & {
  restrictions?: {
    selection: boolean
    disableEval: boolean
    disabledTools: string[]
    root?: string
  }
}

type MCPSessionManagerOptions = {
  serverVersion: string
  registerTools: (
    server: McpServer,
    session: MCPAgentSession,
    onToolSettled: MCPToolSettled,
    restrictions?: MCPSessionOpener['restrictions']
  ) => RegisteredTools | undefined | Promise<RegisteredTools | undefined>
  /** Told when a client's initialize succeeds, so an app chat knows its agent reached the tools. */
  onSessionOpened?: (session: MCPAgentSession) => void
  /**
   * Told when a session ends, so the app stops showing its agent. `evicted` says the server
   * ended it, to make room or after it sat idle, and its client may open another and carry on.
   */
  onSessionClosed?: (sessionId: string, evicted: boolean, resumes?: string) => void
  /** Idle lifetime in ms; 0 disables expiration. Defaults to 15 minutes. */
  sessionIdleTimeoutMs?: number
}

/**
 * How many sessions the server holds at once, those still closing included: each is an McpServer
 * with every tool registered. Past it, the session idle longest makes room for a new one, so the
 * limit bounds what the server holds rather than how many clients it serves. A client whose
 * session made room gets 404 on its next request and opens another; the stdio bridge does that by
 * itself. Only when every session is at work is a new one refused.
 */
const MAX_MCP_SESSIONS = 10
/** App chat ids are random hex; anything else is ignored rather than forwarded. */
const CHAT_ID = /^[0-9a-f]{16,64}$/
/** A session id, as `randomUUID` writes it. */
const SESSION_ID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/

/** The opener a session's first request names through the app's agent, chat, and tool headers. */
export function sessionOpener(header: (name: string) => string | undefined): MCPSessionOpener {
  const kind = header(MCP_AGENT_HEADER)
  const opener: MCPSessionOpener = {
    kind: MCP_AGENT_KINDS.find((candidate) => candidate === kind) ?? 'mcp'
  }
  const chat = header(MCP_CHAT_HEADER)
  if (chat && CHAT_ID.test(chat)) opener.chat = chat
  if (header(MCP_DEFERS_TOOLS_HEADER) === '1') opener.defersTools = true
  const resumes = header(MCP_RESUMES_HEADER)
  if (resumes && SESSION_ID.test(resumes)) opener.resumes = resumes
  if (header('x-openpencil-stdio') === '1') {
    const root = header('x-openpencil-root')
    opener.restrictions = {
      selection: header('x-openpencil-scope') === 'selection',
      disableEval: header('x-openpencil-disable-eval') === '1',
      disabledTools: parseDisabledTools(header('x-openpencil-disabled-tools')),
      root: root ? decodeURIComponent(root) : undefined
    }
  }
  return opener
}
const MCP_SESSION_IDLE_TIMEOUT_MS = 15 * MINUTE_MS
const MAX_SWEEP_INTERVAL_MS = 60_000
// The MCP SDK's close() does not enforce a timeout internally.
const SESSION_CLOSE_TIMEOUT_MS = 5_000

async function closeSession(session: Pick<MCPSession, 'transport' | 'server'>): Promise<void> {
  try {
    await withTimeout(() => session.transport.close(), SESSION_CLOSE_TIMEOUT_MS)
  } catch (e) {
    // Best-effort: the transport may already be closed or in a bad state
    process.stderr.write(`  MCP session: transport close warning (${errorMessage(e)})\n`)
  }
  try {
    await withTimeout(() => session.server.close(), SESSION_CLOSE_TIMEOUT_MS)
  } catch (e) {
    // Best-effort
    process.stderr.write(`  MCP session: server close warning (${errorMessage(e)})\n`)
  }
}

/**
 * The SDK assigns the session ID before it validates the InitializeRequest,
 * so a 200 carrying the session header can still be a JSON-RPC error.
 */
async function isInitializeResult(response: Response, id: string): Promise<boolean> {
  if (!response.ok || response.headers.get('mcp-session-id') !== id) return false
  const message: unknown = await response
    .clone()
    .json()
    .catch(() => undefined)
  return isJSONRPCResultResponse(message)
}

/** Resolve before allocating: an invalid folder must never cost another client its session. */
export async function checkedOpener(
  header: (name: string) => string | undefined,
  roots: MCPRoots | null
) {
  const opener = sessionOpener(header)
  const restrictions = opener.restrictions
  if (restrictions?.root && roots)
    restrictions.root = (await resolveSafePath(restrictions.root, roots)).realPath
  return opener
}

export function createMCPSessionManager({
  serverVersion,
  registerTools,
  onSessionOpened,
  onSessionClosed,
  sessionIdleTimeoutMs = MCP_SESSION_IDLE_TIMEOUT_MS
}: MCPSessionManagerOptions) {
  const sessions = new Map<string, MCPSession>()
  const closing = new Map<string, Promise<void>>()

  function scheduleClose(session: MCPSession, id: string, evicted = false): Promise<void> {
    try {
      if (session.initialized) onSessionClosed?.(id, evicted, session.agent.resumes)
    } catch (e) {
      // Application notification must not prevent resource cleanup.
      process.stderr.write(`  MCP session: close notification warning (${errorMessage(e)})\n`)
    }
    const task = closeSession(session).finally(() => closing.delete(id))
    closing.set(id, task)
    return task
  }

  function notifyOpened(agent: MCPAgentSession) {
    try {
      onSessionOpened?.(agent)
    } catch (e) {
      // Application notification must not fail the client's initialize.
      process.stderr.write(`  MCP session: open notification warning (${errorMessage(e)})\n`)
    }
  }

  /** The app came or went: each session asks it again what it can run, and its client relists. */
  function notifyToolsChanged() {
    for (const session of sessions.values()) {
      void session.tools?.refresh()
      try {
        session.server.sendToolListChanged()
      } catch {
        continue
      }
    }
  }

  function cleanupExpired() {
    if (sessionIdleTimeoutMs === 0) return
    const now = Date.now()
    for (const [id, session] of sessions) {
      if (session.activeRequests === 0 && now - session.lastSeen >= sessionIdleTimeoutMs) {
        sessions.delete(id)
        // Its client may come back, as a stdio bridge does, and opens another session in its place.
        void scheduleClose(session, id, true)
      }
    }
  }

  const sweep =
    sessionIdleTimeoutMs > 0
      ? setInterval(cleanupExpired, Math.min(sessionIdleTimeoutMs, MAX_SWEEP_INTERVAL_MS)).unref()
      : undefined

  const creating = new Map<string, Promise<MCPTransport>>()
  let closed = false

  async function createSession(id: string, opener: MCPSessionOpener): Promise<MCPTransport> {
    if (closed) throw new Error('Session manager is closed')
    const inFlight = creating.get(id)
    if (inFlight) return inFlight

    const promise = (async () => {
      const server = new McpServer(
        { name: 'open-pencil', version: serverVersion },
        { instructions: MCP_SERVER_INSTRUCTIONS }
      )
      const { restrictions, ...agentDetails } = opener
      const agent: MCPAgentSession = { id, ...agentDetails }

      const transport = new WebStandardStreamableHTTPServerTransport({
        sessionIdGenerator: () => id,
        enableJsonResponse: true
      })
      const requests = createPendingRequests(transport)
      let tools: RegisteredTools | undefined
      // Connect the SDK before exposing its transport. The client's HTTP
      // InitializeRequest is processed later by handleRequest; connect() alone
      // does not establish a valid MCP session.
      try {
        tools =
          (await registerTools(server, agent, requests.releaseCancelled, restrictions)) ?? undefined
        await server.connect(transport)
      } catch (e) {
        await closeSession({ transport, server })
        throw e
      }
      // `closed` is mutated by clear() which can run concurrently — TypeScript's
      // control-flow analysis can't track this cross-closure mutation.
      // oxlint-disable-next-line no-unnecessary-condition
      if (closed) {
        // Manager was closed while we were connecting — clean up immediately.
        await closeSession({ transport, server })
        throw new Error('Session manager closed during session creation')
      }
      const session: MCPSession = {
        server,
        requests,
        lastSeen: Date.now(),
        activeRequests: 0,
        initialized: false,
        agent,
        tools,
        transport: {
          close: () => transport.close(),
          handleRequest: (request) => handleSessionRequest(id, session, request)
        }
      }
      // Closing a GET/SSE stream does not close the transport, so only a full
      // close ends the session. Keep the SDK's own protocol cleanup.
      const onclose = transport.onclose
      transport.onclose = () => {
        requests.close()
        try {
          onclose?.()
        } finally {
          void deleteSession(id)
        }
      }
      sessions.set(id, session)
      creating.delete(id)
      return session.transport
    })()

    creating.set(id, promise)
    try {
      return await promise
    } finally {
      creating.delete(id)
    }
  }

  async function handleSessionRequest(
    id: string,
    session: MCPSession,
    request: Request
  ): Promise<Response> {
    session.activeRequests++
    session.lastSeen = Date.now()
    try {
      const response = await session.requests.handle(request)
      if (!session.initialized) {
        session.initialized = await isInitializeResult(response, id)
        if (!session.initialized) await deleteSession(id)
        else notifyOpened(session.agent)
      }
      return response
    } catch (error) {
      if (!session.initialized) await deleteSession(id)
      throw error
    } finally {
      session.activeRequests--
      session.lastSeen = Date.now()
    }
  }

  function resolveTransport(
    sessionId: string | undefined,
    opener: MCPSessionOpener = { kind: 'mcp' },
    mayEvict = true
  ): Promise<MCPTransport | { error: 'too_many' | 'closed' }> {
    if (closed) return Promise.resolve({ error: 'closed' })
    cleanupExpired()
    const existing = sessionId ? sessions.get(sessionId) : undefined
    if (existing) return Promise.resolve(existing.transport)
    // Reuse an in-flight creation for the same sessionId before enforcing the cap.
    if (sessionId) {
      const inFlight = creating.get(sessionId)
      if (inFlight) {
        // Wrap with the same catch as createSession so clear() during
        // in-flight creation returns { error: 'closed' } instead of throwing.
        return inFlight.catch((e) => {
          if (closed) return { error: 'closed' as const }
          throw e
        })
      }
    }
    if (sessions.size + creating.size + closing.size >= MAX_MCP_SESSIONS) {
      // Only a request that starts a session may take another's place: a stray one must not.
      const evicted = mayEvict ? evictLongestIdle() : null
      if (!evicted) return Promise.resolve({ error: 'too_many' })
      // The slot is free once the evicted session has closed; another opener may take it first.
      return evicted.then(() => resolveTransport(sessionId, opener, mayEvict))
    }
    return createSession(sessionId ?? randomUUID(), opener).catch((e) => {
      // If the manager was closed during session creation, return the structured
      // error instead of letting the throw escape as a route-level 500.
      if (closed) return { error: 'closed' as const }
      throw e
    })
  }

  /**
   * Closes the initialized session that has gone longest without a request and has none running,
   * for a new one to take its place, or answers null when every session is at work. A session
   * not yet initialized is still opening, so it is never taken.
   */
  function evictLongestIdle(): Promise<void> | null {
    let oldest: { id: string; session: MCPSession } | undefined
    for (const [id, session] of sessions) {
      if (!session.initialized || session.activeRequests > 0) continue
      if (!oldest || session.lastSeen < oldest.session.lastSeen) oldest = { id, session }
    }
    if (!oldest) return null
    sessions.delete(oldest.id)
    return scheduleClose(oldest.session, oldest.id, true)
  }

  /**
   * Look up an existing session's transport without creating a new session.
   * Used for DELETE requests where creating a session just to delete it
   * would waste a session slot.
   */
  function getExistingTransport(
    sessionId: string | undefined
  ): MCPTransport | { error: 'not_found' | 'closed' } {
    if (closed) return { error: 'closed' }
    cleanupExpired()
    if (!sessionId) return { error: 'not_found' }
    const existing = sessions.get(sessionId)
    if (existing) return existing.transport
    return { error: 'not_found' }
  }

  async function deleteSession(sessionId: string | undefined): Promise<void> {
    if (closed) return
    if (!sessionId) return
    const session = sessions.get(sessionId)
    if (!session) return closing.get(sessionId)
    sessions.delete(sessionId)
    await scheduleClose(session, sessionId)
  }

  async function clear() {
    closed = true
    clearInterval(sweep)
    // Collect sessions before awaiting in-flight creations so new sessions
    // can't be added during shutdown.
    const all = [...sessions]
    sessions.clear()
    // Wait for in-flight session creations to finish (they will check
    // `closed` and clean up without storing the session).
    const inFlight = [...creating.values()]
    await Promise.allSettled(inFlight)
    creating.clear()
    // Await both previously-scheduled closes (from cleanupExpired/deleteSession)
    // and closes for sessions still alive at clear() time.
    await Promise.allSettled([
      ...closing.values(),
      ...all.map(([id, session]) => scheduleClose(session, id))
    ])
  }

  return { clear, deleteSession, getExistingTransport, notifyToolsChanged, resolveTransport }
}

/** Whether `request` is an `initialize` call, the only kind that may take another session's place. */
export async function startsSession(request: Request): Promise<boolean> {
  const body: unknown = await request
    .clone()
    .json()
    .catch(() => undefined)
  return isJSONRPCRequest(body) && isInitializeRequest(body)
}
