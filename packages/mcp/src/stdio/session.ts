import { request } from 'node:http'
import type { ClientRequest, RequestOptions } from 'node:http'

import {
  isInitializeRequest,
  parseJSONRPCMessage,
  type JSONRPCMessage
} from '@modelcontextprotocol/server'
import { createParser, type EventSourceMessage } from 'eventsource-parser'

import { MCP_RESUMES_HEADER } from '@open-pencil/core/constants'
import { errorMessage } from '@open-pencil/std/errors'
import { isRecord } from '@open-pencil/std/records'
import { withDeadline, DEADLINE_MS } from '@open-pencil/std/timing'

const MCP_ACCEPT = 'application/json, text/event-stream'
/** The server's answer for a session it gave up or never had. */
const SESSION_NOT_FOUND = 404
/** The server's answer for a token it does not know, as after it restarted with a new one. */
const UNAUTHORIZED = 401

type Session = { id: string; version?: string }

function sessionHeaders(session: Session): Record<string, string> {
  const headers: Record<string, string> = { 'mcp-session-id': session.id }
  if (session.version) headers['mcp-protocol-version'] = session.version
  return headers
}

type MCPSessionOptions = {
  httpRequest: (
    method: string,
    path: string,
    body?: Record<string, unknown>,
    headers?: Record<string, string>
  ) => Promise<{ status: number; data: unknown; sessionId?: string }>
  /** Where a request goes on the transport in use, or null before one is resolved. */
  requestOptions: (
    method: string,
    path: string,
    headers: Record<string, string>
  ) => RequestOptions | null
  /** Reads the server's token again, and says whether it changed. */
  refreshAuth: (refused: string | null) => Promise<boolean>
  currentToken: () => string | null
  /** Takes what the server sends outside a response, such as a changed tool list. */
  onMessage?: (message: JSONRPCMessage) => void
  reconnectDelayMs: number
}

/**
 * The HTTP MCP session a stdio client's messages go through: opened by its initialize request,
 * opened again when the server gave it up, and given back when the client leaves.
 */
export function createMCPSession({
  httpRequest,
  requestOptions,
  refreshAuth,
  currentToken,
  onMessage,
  reconnectDelayMs
}: MCPSessionOptions) {
  let closed = false
  const initializing = new Set<Promise<unknown>>()
  let mcpSession: Session | undefined
  // What opened the session, kept to open another once the server gives this one up.
  let mcpOpening: { message: JSONRPCMessage; restrictions: Record<string, string> } | undefined
  let mcpRecovery: Promise<void> | null = null
  // The session the server gave up, which the one opened in its place stands for.
  let mcpGivenUp: string | undefined
  let mcpEvents: ClientRequest | undefined
  let mcpEventsTimer: ReturnType<typeof setTimeout> | undefined

  async function postMCP(message: JSONRPCMessage, headers: Record<string, string>) {
    const send = () => httpRequest('POST', '/mcp', message, { Accept: MCP_ACCEPT, ...headers })
    const sent = currentToken()
    const response = await send()
    // Once, with the token a restarted server wrote; a second refusal is the caller's to hear.
    return response.status === UNAUTHORIZED && (await refreshAuth(sent)) ? send() : response
  }

  function deleteMCP(session: Session) {
    return httpRequest('DELETE', '/mcp', undefined, sessionHeaders(session))
  }

  function mcpFailure(status: number): Error {
    return new Error(`MCP server returned HTTP ${status}; reconnect the stdio client`)
  }

  async function openMCP(
    message: JSONRPCMessage,
    restrictions: Record<string, string>,
    resumes?: string
  ) {
    const response = await postMCP(
      message,
      resumes ? { ...restrictions, [MCP_RESUMES_HEADER]: resumes } : restrictions
    )
    if (response.status < 200 || response.status >= 300) throw mcpFailure(response.status)
    if (!response.sessionId) {
      if (resumes) throw new Error('MCP session not initialized')
      return response
    }
    const result = isRecord(response.data) ? response.data.result : undefined
    const version =
      isRecord(result) && typeof result.protocolVersion === 'string'
        ? result.protocolVersion
        : undefined
    const candidate = { id: response.sessionId, version }
    try {
      if (resumes && !closed) {
        const ack = await postMCP(
          { jsonrpc: '2.0', method: 'notifications/initialized' },
          sessionHeaders(candidate)
        )
        if (ack.status < 200 || ack.status >= 300) throw mcpFailure(ack.status)
      }
      if (closed) throw new Error('MCP session closed')
    } catch (error) {
      await deleteMCP(candidate).catch(() => undefined)
      throw error
    }
    mcpSession = candidate
    mcpOpening = { message, restrictions }
    listenMCP()
    return response
  }

  /**
   * Opens a session with what opened the first, for requests that have none: the server gave
   * theirs up, as after it sat idle or the server restarted, or an earlier attempt failed.
   * Requests waiting at once share one attempt, and a failed one leaves the next free to try.
   */
  function reopenMCP(): Promise<void> {
    if (mcpRecovery) return mcpRecovery
    // A session opened after `end` took stock of the pending work would never be given back.
    if (closed) return Promise.reject(new Error('MCP session closed'))
    const opening = mcpOpening
    if (!opening) return Promise.reject(new Error('MCP session not initialized'))
    mcpRecovery = (async () => {
      await openMCP(opening.message, opening.restrictions, mcpGivenUp)
      mcpGivenUp = undefined
    })().finally(() => {
      mcpRecovery = null
    })
    return mcpRecovery
  }

  async function sendMCP(message: JSONRPCMessage, mayRecover: boolean): Promise<unknown> {
    if (!mcpSession) await reopenMCP()
    const session = mcpSession
    if (!session) throw new Error('MCP session not initialized')
    const response = await postMCP(message, sessionHeaders(session))
    if (response.status === SESSION_NOT_FOUND && mayRecover) {
      // Another request may have replaced the session already.
      if (mcpSession === session) {
        mcpSession = undefined
        mcpGivenUp = session.id
      }
      return sendMCP(message, false)
    }
    if (response.status >= 400) throw mcpFailure(response.status)
    return response.status === 202 ? null : response.data
  }

  /**
   * Reads the session's event stream, where the server sends what no request asked for. The
   * stream is asked for again when it ends or fails while the session lasts; a session the
   * server gave up has none, and its replacement starts its own.
   */
  function listenMCP() {
    clearTimeout(mcpEventsTimer)
    mcpEvents?.destroy()
    mcpEvents = undefined
    const session = mcpSession
    if (!session || !onMessage || closed) return
    const sent = currentToken()
    const options = requestOptions('GET', '/mcp', {
      Accept: 'text/event-stream',
      ...sessionHeaders(session)
    })
    const retry = (stream?: ClientRequest) => {
      if (closed || mcpSession !== session || mcpEvents !== stream) return
      clearTimeout(mcpEventsTimer)
      mcpEventsTimer = setTimeout(listenMCP, reconnectDelayMs)
      mcpEventsTimer.unref()
    }
    if (!options) return retry()
    const again = () => retry(req)
    const req = request(options, (res) => {
      if (res.statusCode !== 200) {
        res.resume()
        if (res.statusCode === SESSION_NOT_FOUND) return
        if (res.statusCode === UNAUTHORIZED) void refreshAuth(sent).then(again, again)
        else again()
        return
      }
      const parser = createParser({ onEvent: forwardEvent })
      res.setEncoding('utf-8')
      res.on('data', (chunk: string) => parser.feed(chunk))
      res.on('end', again)
      res.on('error', again)
    })
    // The stream alone must not keep the process running once its client is gone.
    req.on('socket', (socket) => socket.unref())
    req.on('error', again)
    req.end()
    mcpEvents = req
  }

  function forwardEvent({ data }: EventSourceMessage) {
    if (!data) return
    try {
      onMessage?.(parseJSONRPCMessage(JSON.parse(data)))
    } catch (error) {
      // What is not a message is not the client's to read.
      process.stderr.write(`  MCP events: ignored one (${errorMessage(error)})\n`)
    }
  }

  async function forward(message: JSONRPCMessage, restrictions: Record<string, string>) {
    if (closed) throw new Error('MCP session closed')
    if (isInitializeRequest(message)) {
      const pending = openMCP(message, restrictions)
      initializing.add(pending)
      try {
        return parseJSONRPCMessage((await pending).data)
      } finally {
        initializing.delete(pending)
      }
    }
    const data = await sendMCP(message, true)
    return data === null ? null : parseJSONRPCMessage(data)
  }

  /** Gives the session back to the server, which holds only a few. */
  async function end(): Promise<void> {
    const session = mcpSession
    mcpSession = undefined
    close()
    await withDeadline(DEADLINE_MS.slowRequest, async () => {
      await Promise.allSettled([...initializing, mcpRecovery])
      if (session) await deleteMCP(session)
    })
  }

  function close(): void {
    closed = true
    clearTimeout(mcpEventsTimer)
    mcpEvents?.destroy()
    mcpEvents = undefined
  }

  return { forward, end, close }
}
