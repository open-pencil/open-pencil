import * as v from 'valibot'

import { automationMessageTextSchema, type AutomationMessage } from '@open-pencil/collab/automation'
import { errorMessage } from '@open-pencil/std/errors'
import { randomHex } from '@open-pencil/std/random'
/**
 * Browser-side automation handler.
 *
 * Connects to the bridge via WebSocket, receives RPC requests,
 * executes them against the live EditorStore, and sends results back.
 */
import { isRecord } from '@open-pencil/std/records'
import { SECOND_MS } from '@open-pencil/std/timing'

import { endAgentSession, readAgentSession } from '@/app/automation/agents'
import { makeFigmaFromStore } from '@/app/automation/bridge/figma-factory'
import type { AutomationFiles } from '@/app/automation/bridge/file-handlers'
import { createAutomationCommandHandlers } from '@/app/automation/bridge/handlers'
import { watchDocumentTurns } from '@/app/automation/execution/lock'
import type { EditorStore } from '@/app/editor/active-store'

/**
 * The connections each MCP session's calls came over, across bridges: restarting MCP opens a new
 * bridge while the old socket is still closing, and that close must not end a session the new
 * connection carries, so a session ends only with its last connection.
 */
const sessionSockets = new Map<string, Set<WebSocket>>()

/**
 * The MCP server's `/files/`, beside the socket the app connects to, where a browser app reads and
 * writes the paths the file tools name. Each folder is one URL segment, so the URL ends in the
 * file's own name; a leading separator stays as an empty segment, as in a Windows share's `\\`.
 */
/** How long the bridge waits before connecting again: the app restarts in about this long. */
const RECONNECT_DELAY_MS = 2 * SECOND_MS

export function automationFiles(automationURL: string, token: string): AutomationFiles {
  const base = new URL(automationURL.replace(/^ws/, 'http'))
  return {
    url: (path) => new URL(`/files/${path.split(/[\\/]/).map(encodeURIComponent).join('/')}`, base),
    headers: { authorization: `Bearer ${token}` }
  }
}

export function connectAutomation(
  getStore: () => EditorStore,
  authToken: string | null,
  automationURL: string
) {
  const token = authToken ?? randomHex(32)
  let ws: WebSocket | null = null
  let reconnectTimer: ReturnType<typeof setTimeout> | undefined
  let intentionalDisconnect = false

  const { handleRequest: handleAutomationRequest } = createAutomationCommandHandlers(
    makeFigmaFromStore,
    automationFiles(automationURL, token)
  )

  /**
   * Calls still running, by request id, with the connection each came over. The bridge cancels
   * one once it stops waiting, and a closed connection cancels its own: no one waits for them.
   */
  const running = new Map<string, { controller: AbortController; socket: WebSocket }>()

  function connect() {
    let socket: WebSocket
    try {
      socket = new WebSocket(automationURL)
      ws = socket
    } catch (e) {
      console.error(
        '[Automation] WebSocket constructor failed:',
        e instanceof Error ? e.message : e
      )
      scheduleReconnect()
      return
    }

    socket.onopen = () => {
      console.debug('[Automation] WebSocket connected to MCP server')
      socket.send(JSON.stringify({ type: 'register', token } satisfies AutomationMessage))
    }

    socket.onmessage = async (event) => {
      try {
        // Requests from the MCP bridge, and its cancellation of one it stopped waiting for; the
        // register prompt needs no answer, since the app registers once it connects.
        const parsed = v.safeParse(automationMessageTextSchema, event.data)
        if (!parsed.success) {
          if (parsed.issues.some((issue) => issue.type === 'parse_json'))
            console.warn('Failed to parse WebSocket message:', v.summarize(parsed.issues))
          return
        }
        const msg = parsed.output
        if (msg.type === 'cancel') {
          // Only the connection a call came over can cancel it.
          const call = running.get(msg.id)
          if (call?.socket === socket) {
            call.controller.abort(new Error('The MCP call timed out and was cancelled'))
          }
          return
        }
        if (msg.type !== 'request') return
        const session = isRecord(msg.args) ? readAgentSession(msg.args.agent) : null
        if (session) {
          const sockets = sessionSockets.get(session.session) ?? new Set<WebSocket>()
          sockets.add(socket)
          sessionSockets.set(session.session, sockets)
        }
        const controller = new AbortController()
        const call = { controller, socket }
        running.set(msg.id, call)
        // An edit waits for its turn while other agents edit the document; the server times its
        // run from when it starts, so the wait does not count against it.
        watchDocumentTurns(controller.signal, () => {
          if (socket.readyState !== WebSocket.OPEN) return
          socket.send(JSON.stringify({ type: 'started', id: msg.id } satisfies AutomationMessage))
        })
        try {
          const result = await handleAutomationRequest(
            getStore(),
            msg.command,
            msg.args,
            controller.signal
          )
          if (socket.readyState !== WebSocket.OPEN) return
          socket.send(JSON.stringify({ type: 'response', id: msg.id, ...(result as object) }))
        } catch (e) {
          if (socket.readyState !== WebSocket.OPEN) return
          const failed: AutomationMessage = {
            type: 'response',
            id: msg.id,
            ok: false,
            error: errorMessage(e)
          }
          socket.send(JSON.stringify(failed))
        } finally {
          if (running.get(msg.id) === call) running.delete(msg.id)
        }
      } catch (e) {
        console.warn('Failed to parse WebSocket message:', e)
      }
    }

    socket.onclose = (event) => {
      if (ws === socket) ws = null
      for (const call of running.values()) {
        if (call.socket === socket) {
          call.controller.abort(new Error('The MCP connection closed before the call finished'))
        }
      }
      // Sessions that reached the app only over this connection cannot any more, so their agents
      // leave; ones that also came another way, such as over a newer connection, stay.
      for (const [id, sockets] of sessionSockets) {
        if (!sockets.delete(socket) || sockets.size > 0) continue
        sessionSockets.delete(id)
        endAgentSession(id)
      }
      if (intentionalDisconnect || event.code === 1000) return
      console.warn('[Automation] WebSocket closed:', `code=${event.code} reason=${event.reason}`)
      scheduleReconnect()
    }

    socket.onerror = (event) => {
      console.warn('[Automation] WebSocket error:', event)
      socket.close()
    }
  }

  function scheduleReconnect() {
    clearTimeout(reconnectTimer)
    reconnectTimer = setTimeout(connect, RECONNECT_DELAY_MS)
  }

  function disconnect() {
    intentionalDisconnect = true
    clearTimeout(reconnectTimer)
    ws?.close()
    ws = null
  }

  connect()
  return { disconnect, token }
}
