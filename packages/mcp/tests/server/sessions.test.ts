import { afterEach, describe, expect, setSystemTime, spyOn, test } from 'bun:test'

import { McpServer } from '@modelcontextprotocol/server'

import {
  createMCPSessionManager,
  sessionOpener,
  startsSession,
  type MCPTransport
} from '#mcp/server/sessions'
import { registerTools } from '#mcp/tool/registration'

const managers: ReturnType<typeof createMCPSessionManager>[] = []
afterEach(async () => {
  await Promise.all(managers.splice(0).map((manager) => manager.clear()))
})

function manager(options: Partial<Parameters<typeof createMCPSessionManager>[0]> = {}) {
  const instance = createMCPSessionManager({
    serverVersion: '0.0.0',
    registerTools: () => undefined,
    ...options
  })
  managers.push(instance)
  return instance
}

function request(body: unknown, sessionId?: string) {
  return new Request('http://localhost/mcp', {
    method: 'POST',
    headers: {
      accept: 'application/json, text/event-stream',
      'content-type': 'application/json',
      ...(sessionId ? { 'mcp-session-id': sessionId } : {})
    },
    body: JSON.stringify(body)
  })
}

const initialize = {
  jsonrpc: '2.0',
  id: 1,
  method: 'initialize',
  params: {
    protocolVersion: '2025-06-18',
    capabilities: {},
    clientInfo: { name: 'test', version: '1' }
  }
}

async function transport(instance: ReturnType<typeof manager>): Promise<MCPTransport> {
  const result = await instance.resolveTransport(undefined)
  if ('error' in result) throw new Error(result.error)
  return result
}

async function initialized(instance: ReturnType<typeof manager>) {
  const connection = await transport(instance)
  const response = await connection.handleRequest(request(initialize))
  expect(response.status).toBe(200)
  const id = response.headers.get('mcp-session-id')
  if (!id) throw new Error('Missing session id')
  return { connection, id }
}

describe('MCP session lifecycle', () => {
  test('registration and SDK connection failures release reservations and close resources', async () => {
    const close = spyOn(McpServer.prototype, 'close')
    const connect = spyOn(McpServer.prototype, 'connect')
    try {
      const broken = manager({
        registerTools: () => {
          throw new Error('registration failed')
        }
      })
      for (let i = 0; i < 12; i++) {
        const result = await broken.resolveTransport(undefined).catch((error: unknown) => error)
        expect(result).toEqual(new Error('registration failed'))
      }
      expect(close).toHaveBeenCalledTimes(12)
      const instance = manager()
      connect.mockRejectedValueOnce(new Error('connect failed'))
      const result = await instance.resolveTransport(undefined).catch((error: unknown) => error)
      expect(result).toEqual(new Error('connect failed'))
      expect(close).toHaveBeenCalledTimes(13)
      await initialized(instance)
    } finally {
      connect.mockRestore()
      close.mockRestore()
    }
  })

  test('shutdown during SDK connection closes the allocation without publishing a session', async () => {
    const release = deferred<undefined>()
    const connect = spyOn(McpServer.prototype, 'connect').mockImplementationOnce(async () => {
      await release.promise
    })
    try {
      const instance = manager()
      const creating = instance.resolveTransport(undefined)
      const closing = instance.clear()
      release.resolve(undefined)
      expect(await creating).toEqual({ error: 'closed' })
      await closing
      expect(await instance.resolveTransport(undefined)).toEqual({ error: 'closed' })
    } finally {
      release.resolve(undefined)
      connect.mockRestore()
    }
  })
  test('rejected requests do not consume session slots', async () => {
    const instance = manager()
    for (let i = 0; i < 12; i++) {
      const connection = await transport(instance)
      const response = await connection.handleRequest(
        new Request('http://localhost/mcp', {
          headers: { accept: 'text/event-stream' }
        })
      )
      expect(response.status).toBe(400)
    }
    await initialized(instance)
  })

  test('JSON-RPC initialization errors release their allocated session', async () => {
    const ended: string[] = []
    const instance = manager({
      onSessionClosed: (id) => {
        ended.push(id)
      }
    })
    for (let i = 0; i < 12; i++) {
      const connection = await transport(instance)
      await connection.handleRequest(request({ ...initialize, params: { protocolVersion: 42 } }))
    }
    expect(ended).toHaveLength(0)
    await initialized(instance)
  })

  test('concurrent initializations respect capacity and DELETE permits repeated reconnects', async () => {
    const instance = manager()
    const results = await Promise.all(
      Array.from({ length: 12 }, () => instance.resolveTransport(undefined))
    )
    const connections = results.filter((result): result is MCPTransport => !('error' in result))
    expect(connections).toHaveLength(10)
    expect(results.filter((result) => 'error' in result)).toHaveLength(2)
    for (const connection of connections) {
      const response = await connection.handleRequest(request(initialize))
      const id = response.headers.get('mcp-session-id')
      if (!id) throw new Error('Missing session id')
      await instance.deleteSession(id)
    }
    for (let i = 0; i < 12; i++) {
      const { id } = await initialized(instance)
      await instance.deleteSession(id)
      expect(instance.getExistingTransport(id)).toEqual({ error: 'not_found' })
    }
  })

  test('counts resources still closing until cleanup completes', async () => {
    const instance = manager()
    const connections = await Promise.all(Array.from({ length: 10 }, () => initialized(instance)))
    const first = connections[0]
    if (!first) throw new Error('Missing session')
    const release = deferred<undefined>()
    const originalClose = first.connection.close
    const close = spyOn(first.connection, 'close').mockImplementationOnce(async () => {
      await release.promise
      await originalClose()
    })
    try {
      const closing = instance.deleteSession(first.id)
      // The one still closing holds its slot, so a new session needs another to make room.
      await initialized(instance)
      const gone = connections
        .slice(1)
        .filter(({ id }) => 'error' in instance.getExistingTransport(id))
      expect(gone).toHaveLength(1)
      release.resolve(undefined)
      await closing
    } finally {
      release.resolve(undefined)
      close.mockRestore()
    }
  })

  test('a new session takes the place of the one idle longest', async () => {
    const ended: string[] = []
    const instance = manager({ onSessionClosed: (id) => ended.push(id) })
    const start = Date.now()
    try {
      const sessions = []
      for (let i = 0; i < 10; i++) {
        setSystemTime(new Date(start + i * 1000))
        sessions.push(await initialized(instance))
      }
      const [first, second] = sessions
      if (!first || !second) throw new Error('Missing session')
      // The first one is used again, so the second has now waited longest.
      setSystemTime(new Date(start + 20_000))
      const ping = await first.connection.handleRequest(
        request({ jsonrpc: '2.0', id: 2, method: 'ping' }, first.id)
      )
      expect(ping.status).toBe(200)
      setSystemTime(new Date(start + 30_000))
      await initialized(instance)
      expect(ended).toEqual([second.id])
      expect(instance.getExistingTransport(second.id)).toEqual({ error: 'not_found' })
      expect(instance.getExistingTransport(first.id)).toBe(first.connection)
    } finally {
      setSystemTime()
    }
  })

  test("a request that starts no session takes no other session's place", async () => {
    const instance = manager()
    const sessions = await Promise.all(Array.from({ length: 10 }, () => initialized(instance)))
    expect(await instance.resolveTransport(undefined, { kind: 'mcp' }, false)).toEqual({
      error: 'too_many'
    })
    for (const { connection, id } of sessions) {
      expect(instance.getExistingTransport(id)).toBe(connection)
    }
  })

  test.each([
    ['an initialize call', initialize, true],
    ['a bare method', { method: 'initialize' }, false],
    ['a notification', { ...initialize, id: undefined }, false],
    ['bad params', { ...initialize, params: { protocolVersion: 42 } }, false],
    ['a ping', { jsonrpc: '2.0', id: 1, method: 'ping' }, false],
    ['a batch', [{ jsonrpc: '2.0', id: 1, method: 'initialize' }], false],
    ['text that is not JSON', '{nope', false]
  ])('tells whether %s starts a session', async (_name, body, expected) => {
    const text = typeof body === 'string' ? body : JSON.stringify(body)
    expect(
      await startsSession(new Request('http://localhost/mcp', { method: 'POST', body: text }))
    ).toBe(expected)
  })

  test('says which session a new one replaces, and only a session id', async () => {
    const instance = manager()
    const header = (value: string | undefined) => (name: string) =>
      name === 'x-openpencil-resumes' ? value : undefined
    const id = '123e4567-e89b-12d3-a456-426614174000'
    expect(sessionOpener(header(id)).resumes).toBe(id)
    expect(sessionOpener(header('../etc/passwd')).resumes).toBeUndefined()
    expect(sessionOpener(header(undefined)).resumes).toBeUndefined()
    await instance.clear()
  })

  test('tells the app a session ended to make room, and which it replaces', async () => {
    const opened: [string, string | undefined][] = []
    const closedBy: [string, boolean, string | undefined][] = []
    const instance = manager({
      onSessionOpened: (agent) => opened.push([agent.id, agent.resumes]),
      onSessionClosed: (id, evicted, resumes) => closedBy.push([id, evicted, resumes])
    })
    const first = await initialized(instance)
    for (let i = 0; i < 9; i++) await initialized(instance)
    const replacement = await instance.resolveTransport(undefined, {
      kind: 'mcp',
      resumes: first.id
    })
    if ('error' in replacement) throw new Error(replacement.error)
    const response = await replacement.handleRequest(request(initialize))
    const id = response.headers.get('mcp-session-id')
    if (!id) throw new Error('Missing session id')
    expect(closedBy).toEqual([[first.id, true, undefined]])
    expect(opened.at(-1)).toEqual([id, first.id])
    await instance.deleteSession(first.id)
    expect(closedBy).toHaveLength(1)
    await instance.deleteSession(id)
    expect(closedBy.at(-1)).toEqual([id, false, first.id])
  })

  test('a new session is refused while every session is at work', async () => {
    const started: (() => void)[] = []
    const finish = deferred<undefined>()
    const instance = manager({
      registerTools: (server) => {
        server.registerTool('wait', {}, async () => {
          started.shift()?.()
          await finish.promise
          return { content: [] }
        })
      }
    })
    const pending: Promise<Response>[] = []
    try {
      for (let i = 0; i < 10; i++) {
        const { connection, id } = await initialized(instance)
        const running = deferred<undefined>()
        started.push(() => running.resolve(undefined))
        const call = { jsonrpc: '2.0', id: 2, method: 'tools/call', params: { name: 'wait' } }
        pending.push(connection.handleRequest(request(call, id)))
        await running.promise
      }
      expect(await instance.resolveTransport(undefined)).toEqual({ error: 'too_many' })
    } finally {
      finish.resolve(undefined)
      await Promise.all(pending)
    }
    // Once a call finishes, its session can make room again.
    await initialized(instance)
  })
})

function deferred<T>() {
  let resolve: (value: T) => void = () => undefined
  const promise = new Promise<T>((done) => {
    resolve = done
  })
  return { promise, resolve }
}

describe('MCP idle expiration', () => {
  test('completed cancelled tools do not pin sessions or send a JSON-RPC response', async () => {
    const started = deferred<AbortSignal | undefined>()
    const finish = deferred<undefined>()
    const instance = manager({
      sessionIdleTimeoutMs: 1000,
      registerTools: (server, agentSession, onToolSettled) =>
        registerTools(server, {
          policy: { allowEval: false, disabledTools: [], scope: 'document' },
          agentSession,
          onToolSettled,
          sendRPC: async (body, signal) => {
            // The session also asks which documents are open; only the tool call is cancelled.
            if (body.command === 'tool') started.resolve(signal)
            await finish.promise
            return { ok: true, result: { id: 'page', name: 'Page' } }
          }
        })
    })
    const { connection, id } = await initialized(instance)
    const pending = connection.handleRequest(
      request(
        {
          jsonrpc: '2.0',
          id: 2,
          method: 'tools/call',
          params: { name: 'get_current_page', arguments: {} }
        },
        id
      )
    )
    const signal = await started.promise
    try {
      expect(signal?.aborted).toBe(false)
      const cancelled = await connection.handleRequest(
        request(
          {
            jsonrpc: '2.0',
            method: 'notifications/cancelled',
            params: { requestId: 2 }
          },
          id
        )
      )
      expect(cancelled.status).toBe(202)
      expect(signal?.aborted).toBe(true)
      const clockWhileRunning = spyOn(Date, 'now').mockReturnValue(Date.now() + 10_000)
      try {
        expect(instance.getExistingTransport(id)).toBe(connection)
      } finally {
        clockWhileRunning.mockRestore()
      }
      finish.resolve(undefined)
      const response = await pending
      expect(response.status).toBe(202)
      expect(await response.text()).toBe('')
      const ping = await connection.handleRequest(
        request({ jsonrpc: '2.0', id: 3, method: 'ping' }, id)
      )
      expect(ping.status).toBe(200)
      const clock = spyOn(Date, 'now').mockReturnValue(Date.now() + 1001)
      try {
        expect(instance.getExistingTransport(id)).toEqual({ error: 'not_found' })
      } finally {
        clock.mockRestore()
      }
    } finally {
      finish.resolve(undefined)
      await instance.clear()
      await pending
    }
  })

  test.each(['DELETE', 'shutdown'])(
    '%s closes pending HTTP requests and aborts SDK handlers',
    async (action) => {
      const started = deferred<AbortSignal>()
      const finish = deferred<undefined>()
      const instance = manager({
        registerTools: (server) => {
          server.registerTool('wait', {}, async (context) => {
            started.resolve(context.mcpReq.signal)
            await finish.promise
            return { content: [] }
          })
        }
      })
      const { connection, id } = await initialized(instance)
      const pending = connection.handleRequest(
        request(
          {
            jsonrpc: '2.0',
            id: 2,
            method: 'tools/call',
            params: { name: 'wait', arguments: {} }
          },
          id
        )
      )
      const signal = await started.promise
      try {
        if (action === 'DELETE') {
          const response = await connection.handleRequest(
            new Request('http://localhost/mcp', {
              method: 'DELETE',
              headers: { 'mcp-session-id': id }
            })
          )
          expect(response.status).toBe(200)
          await instance.deleteSession(id)
        } else {
          await instance.clear()
        }
        expect(signal.aborted).toBe(true)
        expect((await pending).status).toBe(404)
      } finally {
        finish.resolve(undefined)
      }
    }
  )

  test('reclaims abandoned sessions in the background without another allocation', async () => {
    const ended = deferred<string>()
    let evictedBy: boolean | undefined
    const instance = manager({
      sessionIdleTimeoutMs: 20,
      onSessionClosed: (id, evicted) => {
        evictedBy = evicted
        ended.resolve(id)
      }
    })
    const { id } = await initialized(instance)
    const clock = spyOn(Date, 'now').mockReturnValue(Date.now() + 100)
    try {
      expect(await ended.promise).toBe(id)
      // Its client may come back, so the app keeps its document for the session in its place.
      expect(evictedBy).toBe(true)
      expect(instance.getExistingTransport(id)).toEqual({ error: 'not_found' })
      await initialized(instance)
    } finally {
      clock.mockRestore()
    }
  })

  test('expires an existing ID before touching it, and permits disabling expiration', async () => {
    const instance = manager({ sessionIdleTimeoutMs: 20 })
    const persistent = manager({ sessionIdleTimeoutMs: 0 })
    const expired = await initialized(instance)
    const retained = await initialized(persistent)
    const clock = spyOn(Date, 'now').mockReturnValue(Date.now() + 1_000_000)
    try {
      expect(instance.getExistingTransport(expired.id)).toEqual({ error: 'not_found' })
      expect(persistent.getExistingTransport(retained.id)).toBe(retained.connection)
    } finally {
      clock.mockRestore()
    }
  })

  test('protects a pending tool call and starts its idle lifetime at completion', async () => {
    const started = deferred<undefined>()
    const finish = deferred<undefined>()
    const instance = manager({
      sessionIdleTimeoutMs: 1000,
      registerTools: (server) => {
        server.registerTool('wait', {}, async () => {
          started.resolve(undefined)
          await finish.promise
          return { content: [] }
        })
      }
    })
    const { connection, id } = await initialized(instance)
    const disconnect = new AbortController()
    const response = connection.handleRequest(
      new Request(
        request(
          {
            jsonrpc: '2.0',
            id: 2,
            method: 'tools/call',
            params: { name: 'wait', arguments: {} }
          },
          id
        ),
        { signal: disconnect.signal }
      )
    )
    await started.promise
    disconnect.abort()
    const future = Date.now() + 10_000
    const clock = spyOn(Date, 'now').mockReturnValue(future)
    try {
      expect(instance.getExistingTransport(id)).toBe(connection)
      finish.resolve(undefined)
      expect((await response).status).toBe(200)
      clock.mockReturnValue(future + 999)
      expect(instance.getExistingTransport(id)).toBe(connection)
      clock.mockReturnValue(future + 1000)
      expect(instance.getExistingTransport(id)).toEqual({ error: 'not_found' })
    } finally {
      finish.resolve(undefined)
      clock.mockRestore()
    }
  })

  test('SSE disconnection preserves the session, while idle expiration closes its stream', async () => {
    const instance = manager({ sessionIdleTimeoutMs: 1000 })
    const { connection, id } = await initialized(instance)
    const get = () =>
      connection.handleRequest(
        new Request('http://localhost/mcp', {
          headers: { accept: 'text/event-stream', 'mcp-session-id': id }
        })
      )
    const first = await get()
    await first.body?.cancel()
    expect(instance.getExistingTransport(id)).toBe(connection)
    const ping = await connection.handleRequest(
      request({ jsonrpc: '2.0', id: 2, method: 'ping' }, id)
    )
    expect(ping.status).toBe(200)
    const second = await get()
    const reader = second.body?.getReader()
    if (!reader) throw new Error('Missing SSE stream')
    const clock = spyOn(Date, 'now').mockReturnValue(Date.now() + 1000)
    try {
      expect(instance.getExistingTransport(id)).toEqual({ error: 'not_found' })
      expect((await reader.read()).done).toBe(true)
    } finally {
      clock.mockRestore()
      await reader.cancel()
    }
  })

  test('DELETE closes SSE and notifies once before capacity is reused', async () => {
    const closed: string[] = []
    const instance = manager({
      onSessionClosed: (id) => {
        closed.push(id)
      }
    })
    const { connection, id } = await initialized(instance)
    const sse = await connection.handleRequest(
      new Request('http://localhost/mcp', {
        headers: { accept: 'text/event-stream', 'mcp-session-id': id }
      })
    )
    const response = await connection.handleRequest(
      new Request('http://localhost/mcp', {
        method: 'DELETE',
        headers: { 'mcp-session-id': id }
      })
    )
    await instance.deleteSession(id)
    expect(response.status).toBe(200)
    expect(closed).toEqual([id])
    expect(instance.getExistingTransport(id)).toEqual({ error: 'not_found' })
    expect((await sse.body?.getReader().read())?.done).toBe(true)
    await initialized(instance)
    await instance.clear()
    expect(closed.filter((value) => value === id)).toHaveLength(1)
  })
})
