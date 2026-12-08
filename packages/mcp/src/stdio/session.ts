import { request } from 'node:http'
import type { ClientRequest, RequestOptions } from 'node:http'

import {
  isInitializeRequest,
  parseJSONRPCMessage,
  type JSONRPCMessage
} from '@modelcontextprotocol/server'

import { errorMessage } from '@open-pencil/std/errors'

const MCP_ACCEPT = 'application/json, text/event-stream'
/** The server's answer for a session it gave up or never had. */
const SESSION_NOT_FOUND = 404
const SSE_EVENT_END = /\r?\n\r?\n/
const SSE_LINE_END = /\r?\n/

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
  onMessage,
  reconnectDelayMs
}: MCPSessionOptions) {
  let closed = false
  let mcpSession: string | undefined
  // What opened the session, kept to open another once the server gives this one up.
  let mcpOpening: { message: JSONRPCMessage; restrictions: Record<string, string> } | undefined
  let mcpRecovery: Promise<void> | null = null
  let mcpEvents: ClientRequest | undefined
  let mcpEventsTimer: ReturnType<typeof setTimeout> | undefined

  function postMCP(message: JSONRPCMessage, headers: Record<string, string>) {
    return httpRequest('POST', '/mcp', message, { Accept: MCP_ACCEPT, ...headers })
  }

  function mcpFailure(status: number): Error {
    return new Error(`MCP server returned HTTP ${status}; reconnect the stdio client`)
  }

  async function openMCP(message: JSONRPCMessage, restrictions: Record<string, string>) {
    const response = await postMCP(message, restrictions)
    if (response.status >= 400) throw mcpFailure(response.status)
    mcpSession = response.sessionId
    mcpOpening = { message, restrictions }
    listenMCP()
    return response
  }

  /**
   * Opens a session in place of one the server no longer knows, as after it sat idle or the
   * server restarted. Requests that find the same session gone wait for one replacement.
   */
  function recoverMCP(expired: string): Promise<void> {
    if (mcpSession !== expired || !mcpOpening) return mcpRecovery ?? Promise.resolve()
    const { message, restrictions } = mcpOpening
    mcpSession = undefined
    mcpRecovery = (async () => {
      const { sessionId } = await openMCP(message, restrictions)
      if (!sessionId) throw new Error('MCP session not initialized')
      await postMCP(
        { jsonrpc: '2.0', method: 'notifications/initialized' },
        { 'mcp-session-id': sessionId }
      )
    })().finally(() => {
      mcpRecovery = null
    })
    return mcpRecovery
  }

  async function sendMCP(message: JSONRPCMessage, mayRecover: boolean): Promise<unknown> {
    if (mcpRecovery) await mcpRecovery
    const session = mcpSession
    if (!session) throw new Error('MCP session not initialized')
    const response = await postMCP(message, { 'mcp-session-id': session })
    if (response.status === SESSION_NOT_FOUND && mayRecover) {
      await recoverMCP(session)
      return sendMCP(message, false)
    }
    if (response.status >= 400) throw mcpFailure(response.status)
    return response.status === 202 ? null : response.data
  }

  /**
   * Reads the session's event stream, where the server sends what no request asked for. The
   * stream is asked for again when it ends while the session lasts.
   */
  function listenMCP() {
    clearTimeout(mcpEventsTimer)
    mcpEvents?.destroy()
    mcpEvents = undefined
    const session = mcpSession
    if (!session || !onMessage || closed) return
    const options = requestOptions('GET', '/mcp', {
      Accept: 'text/event-stream',
      'mcp-session-id': session
    })
    if (!options) return
    const req = request(options, (res) => {
      if (res.statusCode !== 200) {
        res.resume()
        return
      }
      let buffer = ''
      res.setEncoding('utf-8')
      res.on('data', (chunk: string) => {
        const events = (buffer + chunk).split(SSE_EVENT_END)
        buffer = events.pop() ?? ''
        for (const event of events) forwardEvent(event)
      })
      res.on('end', () => {
        if (closed || mcpSession !== session || mcpEvents !== req) return
        mcpEventsTimer = setTimeout(listenMCP, reconnectDelayMs)
        mcpEventsTimer.unref()
      })
      res.on('error', () => undefined)
    })
    // The stream alone must not keep the process running once its client is gone.
    req.on('socket', (socket) => socket.unref())
    req.on('error', () => undefined)
    req.end()
    mcpEvents = req
  }

  function forwardEvent(event: string) {
    const data = event
      .split(SSE_LINE_END)
      .filter((line) => line.startsWith('data:'))
      .map((line) => line.slice('data:'.length).trimStart())
      .join('\n')
    if (!data) return
    try {
      onMessage?.(parseJSONRPCMessage(JSON.parse(data)))
    } catch (error) {
      // What is not a message is not the client's to read.
      process.stderr.write(`  MCP events: ignored one (${errorMessage(error)})\n`)
    }
  }

  async function forward(message: JSONRPCMessage, restrictions: Record<string, string>) {
    if (isInitializeRequest(message)) {
      return parseJSONRPCMessage((await openMCP(message, restrictions)).data)
    }
    const data = await sendMCP(message, true)
    return data === null ? null : parseJSONRPCMessage(data)
  }

  /** Gives the session back to the server, which holds only a few. */
  async function end(): Promise<void> {
    const session = mcpSession
    mcpSession = undefined
    close()
    if (session) await httpRequest('DELETE', '/mcp', undefined, { 'mcp-session-id': session })
  }

  function close(): void {
    closed = true
    clearTimeout(mcpEventsTimer)
    mcpEvents?.destroy()
    mcpEvents = undefined
  }

  return { forward, end, close }
}
