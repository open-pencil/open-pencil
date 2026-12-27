import { afterEach, beforeEach, describe, expect, spyOn, test } from 'bun:test'

import { SceneGraph } from '@open-pencil/scene-graph'
import { expectDefined } from '@open-pencil/test-support/assert'
import { asDouble } from '@open-pencil/test-support/doubles'

import { agentStarted, endAgentSession, type AgentSession } from '@/app/automation/agents'
import * as handlersModule from '@/app/automation/bridge/handlers'
import { connectAutomation } from '@/app/automation/bridge/server'
import { acquireDocumentEdit } from '@/app/automation/execution/lock'
import { createEditorStore, type EditorStore } from '@/app/editor/session'
import { presenceOf } from '@/app/presence/registry'
const claude: AgentSession = { session: 'bridge-session', kind: 'mcp', client: 'claude-code' }

/** A browser socket: closing it reports the close later, as the WebSocket close handshake does. */
class FakeSocket {
  static readonly OPEN = 1
  static opened: FakeSocket[] = []
  readyState = FakeSocket.OPEN
  onopen: (() => void) | null = null
  onmessage: ((event: { data: string }) => Promise<void>) | null = null
  onclose: ((event: { code: number; reason: string }) => void) | null = null
  onerror: ((event: unknown) => void) | null = null
  readonly sent: string[] = []

  constructor() {
    FakeSocket.opened.push(this)
  }

  send(data: string) {
    this.sent.push(data)
  }

  close() {
    this.readyState = 2
  }

  /** Reports the close the bridge asked for. */
  closed() {
    this.readyState = 3
    this.onclose?.({ code: 1000, reason: '' })
  }

  /** Delivers a tool call from the agent's MCP session. */
  async request(id: string, command = 'unknown', args: object = { agent: claude }) {
    await this.onmessage?.({
      data: JSON.stringify({ type: 'request', id, command, args })
    })
  }

  async cancel(id: string) {
    await this.onmessage?.({ data: JSON.stringify({ type: 'cancel', id }) })
  }
}

const RealWebSocket = globalThis.WebSocket
let store: EditorStore

beforeEach(() => {
  FakeSocket.opened = []
  globalThis.WebSocket = asDouble<typeof WebSocket>(FakeSocket)
  store = createEditorStore(new SceneGraph())
})

afterEach(() => {
  endAgentSession(claude.session)
  store.preparationController.dispose()
  globalThis.WebSocket = RealWebSocket
})

function agents() {
  return presenceOf(store).agents.value
}

function openBridge() {
  const bridge = connectAutomation(() => store, 'token', 'ws://automation.test')
  return { bridge, socket: expectDefined(FakeSocket.opened.at(-1), 'socket') }
}

describe('automation bridge sessions', () => {
  test('restarting MCP keeps the agent of a session the new connection carries', async () => {
    agentStarted(store, claude, expectDefined(store.graph.getPages()[0], 'page').id)
    const old = openBridge()
    await old.socket.request('1')

    old.bridge.disconnect()
    const restarted = openBridge()
    await restarted.socket.request('2')
    old.socket.closed()
    expect(agents()).toHaveLength(1)

    restarted.bridge.disconnect()
    restarted.socket.closed()
    expect(agents()).toHaveLength(0)
  })

  test('a session that only an old connection carried ends with it', async () => {
    agentStarted(store, claude, expectDefined(store.graph.getPages()[0], 'page').id)
    const old = openBridge()
    await old.socket.request('1')

    old.bridge.disconnect()
    openBridge()
    old.socket.closed()
    expect(agents()).toHaveLength(0)
  })
})

/** A call that never finishes, as one waiting for the document does until it is cancelled. */
function pending(): Promise<unknown> {
  return new Promise<unknown>(() => {
    // Never settles.
  })
}

describe('automation bridge calls', () => {
  test('cancelling an open request stops its file download', async () => {
    const response = Promise.withResolvers<Response>()
    const started = Promise.withResolvers<AbortSignal>()
    const waitForFile = (_url: Parameters<typeof fetch>[0], init?: Parameters<typeof fetch>[1]) => {
      const signal = expectDefined(init?.signal, 'file request signal')
      signal.addEventListener('abort', () => response.reject(signal.reason), { once: true })
      started.resolve(signal)
      return response.promise
    }
    const download = spyOn(globalThis, 'fetch').mockImplementation(
      Object.assign(waitForFile, { preconnect: fetch.preconnect })
    )
    const { bridge, socket } = openBridge()
    const opening = socket.request('open', 'open_document', { path: '/root/the-plan.fig' })
    try {
      const downloadSignal = await started.promise
      await socket.cancel('open')

      expect(downloadSignal.aborted).toBe(true)
      await opening
      expect(socket.sent.map((message) => JSON.parse(message))).toContainEqual({
        type: 'response',
        id: 'open',
        ok: false,
        error: expect.any(String)
      })
    } finally {
      response.reject(new Error('Download fixture released'))
      await opening
      bridge.disconnect()
      socket.closed()
      download.mockRestore()
    }
  })

  test('tells the server when an edit queues and starts, and never starts one cancelled in line', async () => {
    const handlers = spyOn(handlersModule, 'createAutomationCommandHandlers').mockReturnValue({
      handleRequest: async (_store, _command, _args, signal) => {
        const release = await acquireDocumentEdit(store, signal)
        release()
        return { ok: true }
      },
      handleTargetCommand: pending
    })
    const releaseOther = await acquireDocumentEdit(store)
    try {
      const { socket } = openBridge()
      const said = (id: string) =>
        socket.sent
          .map((message) => JSON.parse(message))
          .filter((message) => message.id === id)
          .map(({ type, ok }) => (type === 'response' ? { type, ok } : type))
      const cancelled = socket.request('cancelled')
      const waiting = socket.request('waiting')
      expect([said('cancelled'), said('waiting')]).toEqual([['queued'], ['queued']])

      await socket.cancel('cancelled')
      await cancelled
      releaseOther()
      await waiting

      expect(said('cancelled')).toEqual(['queued', { type: 'response', ok: false }])
      expect(said('waiting')).toEqual(['queued', 'started', { type: 'response', ok: true }])
    } finally {
      releaseOther()
      handlers.mockRestore()
    }
  })

  test('closing a connection cancels the calls that came over it', async () => {
    const signals: AbortSignal[] = []
    const handlers = spyOn(handlersModule, 'createAutomationCommandHandlers').mockReturnValue({
      handleRequest: (_store, _command, _args, signal) => {
        if (signal) signals.push(signal)
        return pending()
      },
      handleTargetCommand: pending
    })
    try {
      const { socket } = openBridge()
      void socket.request('1')
      void socket.request('2')
      expect(signals.map((signal) => signal.aborted)).toEqual([false, false])

      socket.closed()

      expect(signals.map((signal) => signal.aborted)).toEqual([true, true])
    } finally {
      handlers.mockRestore()
    }
  })
})
