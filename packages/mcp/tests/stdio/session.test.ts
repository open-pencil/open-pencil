import { describe, expect, test } from 'bun:test'
import { createServer } from 'node:http'
import type { AddressInfo } from 'node:net'

import type { JSONRPCMessage } from '@modelcontextprotocol/server'

import { createDeferred } from '@open-pencil/std/async'
import { DEADLINE_MS, withDeadline } from '@open-pencil/std/timing'

import { createMCPSession } from '#mcp/stdio/session'

type Reply = { status: number; data?: unknown; sessionId?: string }
type Call = {
  method: string
  session: string | undefined
  body: unknown
  version: string | undefined
  resumes: string | undefined
}

const INITIALIZE: JSONRPCMessage = {
  jsonrpc: '2.0',
  id: 1,
  method: 'initialize',
  params: {
    protocolVersion: '2025-06-18',
    capabilities: {},
    clientInfo: { name: 'session-test', version: '0.0.0' }
  }
}
const LIST: JSONRPCMessage = { jsonrpc: '2.0', id: 2, method: 'tools/list' }
const RESULT: JSONRPCMessage = { jsonrpc: '2.0', id: 2, result: { tools: [] } }
const opened = (sessionId: string, protocolVersion = '2025-06-18'): Reply => ({
  status: 200,
  sessionId,
  data: { jsonrpc: '2.0', id: 1, result: { protocolVersion } }
})

/** A session whose server answers each request with the next reply the test queued. */
function scripted(replies: (Reply | Promise<Reply>)[], refreshAuth = async () => false) {
  const calls: Call[] = []
  const session = createMCPSession({
    httpRequest: async (method, _path, body, headers) => {
      calls.push({
        method,
        session: headers?.['mcp-session-id'],
        body,
        version: headers?.['mcp-protocol-version'],
        resumes: headers?.['x-openpencil-resumes']
      })
      const reply = await replies.shift()
      if (!reply) throw new Error(`No reply queued for ${method}`)
      return { data: null, ...reply }
    },
    requestOptions: () => null,
    refreshAuth,
    currentToken: () => null,
    reconnectDelayMs: 1
  })
  return { session, calls }
}

describe('stdio MCP session', () => {
  test('retries with the token a restarted server wrote', async () => {
    let refreshed = 0
    const { session, calls } = scripted(
      [opened('one'), { status: 401 }, { status: 200, data: RESULT }],
      async () => {
        refreshed++
        return true
      }
    )
    await session.forward(INITIALIZE, {})
    expect(await session.forward(LIST, {})).toEqual(RESULT)
    expect(refreshed).toBe(1)
    expect(calls.map((call) => call.session)).toEqual([undefined, 'one', 'one'])
  })

  test('reports a token that stays refused', async () => {
    const { session } = scripted([opened('one'), { status: 401 }])
    await session.forward(INITIALIZE, {})
    expect(session.forward(LIST, {})).rejects.toThrow('HTTP 401')
  })

  test('opens a session again after an attempt the server refused', async () => {
    const { session, calls } = scripted([
      opened('one'),
      { status: 404 },
      { status: 503 },
      // The next request finds no session and opens one itself.
      opened('two'),
      { status: 202 },
      { status: 200, data: RESULT }
    ])
    await session.forward(INITIALIZE, {})
    expect(session.forward(LIST, {})).rejects.toThrow('HTTP 503')
    await Promise.resolve()
    expect(await session.forward(LIST, {})).toEqual(RESULT)
    expect(calls.at(-1)?.session).toBe('two')
    expect(calls.at(-2)?.body).toMatchObject({ method: 'notifications/initialized' })
  })

  test('says which session it replaces, once, when the server gave one up', async () => {
    const { session, calls } = scripted([
      opened('one'),
      { status: 404 },
      opened('two'),
      { status: 202 },
      { status: 200, data: RESULT },
      { status: 200, data: RESULT }
    ])
    await session.forward(INITIALIZE, {})
    expect(calls[0]?.resumes).toBeUndefined()
    await session.forward(LIST, {})
    expect(calls[2]).toMatchObject({ session: undefined, resumes: 'one' })
    await session.forward(LIST, {})
    expect(calls.filter((call) => call.resumes)).toHaveLength(1)
  })

  test('uses the negotiated version of each session through DELETE', async () => {
    const { session, calls } = scripted([
      opened('one'),
      { status: 404 },
      opened('two', '2025-11-25'),
      { status: 202 },
      { status: 200, data: RESULT },
      { status: 200 }
    ])
    await session.forward(INITIALIZE, {})
    await session.forward(LIST, {})
    await session.end()
    expect(calls.map((call) => call.version)).toEqual([
      undefined,
      '2025-06-18',
      undefined,
      '2025-11-25',
      '2025-11-25',
      '2025-11-25'
    ])
  })

  test('a refused handshake releases the candidate and retries from the original session', async () => {
    const { session, calls } = scripted([
      opened('one'),
      { status: 404 },
      opened('two'),
      { status: 403 },
      { status: 200 },
      opened('three'),
      { status: 202 },
      { status: 200, data: RESULT }
    ])
    await session.forward(INITIALIZE, {})
    await expect(session.forward(LIST, {})).rejects.toThrow('HTTP 403')
    expect(calls.at(-1)).toMatchObject({ method: 'DELETE', session: 'two' })
    expect(await session.forward(LIST, {})).toEqual(RESULT)
    expect(calls[5]?.resumes).toBe('one')
  })

  test('gives back a session that opens after the client left', async () => {
    const answer = createDeferred<Reply>()
    const { session, calls } = scripted([answer.promise, { status: 200 }])
    const opening = session.forward(INITIALIZE, {})
    let ended = false
    const ending = session.end().then(() => {
      ended = true
      return undefined
    })
    await Promise.resolve()
    expect(ended).toBe(false)
    answer.resolve(opened('late'))
    await expect(opening).rejects.toThrow('MCP session closed')
    await ending
    expect(calls.at(-1)).toMatchObject({ method: 'DELETE', session: 'late' })
  })

  test('retries a refused stream and forwards a split multiline event', async () => {
    const message: JSONRPCMessage = {
      jsonrpc: '2.0',
      method: 'notifications/tools/list_changed'
    }
    let streams = 0
    let attempts = 0
    const versions: unknown[] = []
    const server = createServer((request, response) => {
      versions.push(request.headers['mcp-protocol-version'])
      streams++
      if (streams === 1) {
        response.writeHead(503).end()
        return
      }
      response.writeHead(200, { 'Content-Type': 'text/event-stream' })
      response.write(': keepalive\r\nevent: message\r\ndata: {"jsonrpc":"2.0",\r')
      setImmediate(() => {
        response.write(`\ndata: "method":"${message.method}"}\r\r`)
      })
    })
    await new Promise<void>((resolve) => {
      server.listen(0, '127.0.0.1', resolve)
    })
    const { port } = server.address() as AddressInfo
    const received = createDeferred<JSONRPCMessage>()
    const session = createMCPSession({
      httpRequest: async () => ({
        ...opened('one'),
        data: { jsonrpc: '2.0', id: 1, result: { protocolVersion: '2025-06-18' } }
      }),
      requestOptions: (method, path, headers) =>
        ++attempts === 2 ? null : { hostname: '127.0.0.1', port, method, path, headers },
      refreshAuth: async () => false,
      currentToken: () => null,
      onMessage: received.resolve,
      reconnectDelayMs: 1
    })
    try {
      await session.forward(INITIALIZE, {})
      expect(await withDeadline(DEADLINE_MS.probe, () => received.promise)).toEqual(message)
      expect(versions).toEqual(['2025-06-18', '2025-06-18'])
      expect(streams).toBe(2)
    } finally {
      session.close()
      server.closeAllConnections()
      await new Promise<void>((resolve) => {
        server.close(() => resolve())
      })
    }
  })
})
