import { describe, expect, it, test, beforeAll, afterAll } from 'bun:test'
import { stat, mkdir, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'

import type { WebSocket } from 'ws'

import { SceneGraph } from '@open-pencil/scene-graph'
import { expectDefined } from '@open-pencil/test-support/assert'

import { startServer, type ServerHandle } from '#mcp/server'
import { parseDiscoveryInfo } from '#mcp/transport/discovery'

import {
  connectMockBrowser,
  openWs,
  readHealth,
  readNextResponse,
  readWsJSON,
  registerMessageSchema,
  responseMessageSchema,
  socketRequest,
  tcpRequest,
  waitForBrowserRegistration,
  type HealthResponse,
  type MockBrowser
} from '../helpers/server'

const isUnix = process.platform !== 'win32'
const SOCKET_DIR = join(tmpdir(), `openpencil-test-server-${process.pid}`)
const SOCKET_PATH = isUnix ? join(SOCKET_DIR, 'mcp.sock') : null
const TEST_AUTH_TOKEN = 'test-auth-token'
let testCounter = 0
let sharedPort = 0

function testSocketPath(): string | null {
  if (!isUnix) return null
  return join(SOCKET_DIR, `mcp-test-${process.pid}-${++testCounter}.sock`)
}

// ---------------------------------------------------------------------------
// Unified transport tests (socket + TCP)
// ---------------------------------------------------------------------------

describe('MCP server unified transport', () => {
  let handle: ServerHandle | null = null

  beforeAll(async () => {
    if (isUnix) await mkdir(SOCKET_DIR, { recursive: true })
    try {
      handle = await startServer({
        httpPort: 0,
        withTcp: true,
        socketPath: SOCKET_PATH,
        authToken: 'test-token-123',
        enableEval: false,
        mcpRoot: null
      })
      sharedPort = handle.httpPort
    } catch (e) {
      await handle?.close().catch(() => undefined)
      throw e
    }
  })

  afterAll(async () => {
    await handle?.close()
    if (isUnix) await rm(SOCKET_DIR, { recursive: true, force: true })
  })

  describe('TCP HTTP endpoint', () => {
    it('responds to /health', async () => {
      const result = await tcpRequest(sharedPort, 'GET', '/health')
      expect(result.status).toBe(200)
      const health = result.data as HealthResponse
      expect(health.version).toBeTruthy()
      expect(health.status).toBe('no_app')
      expect(health.authRequired).toBe(true)
    })

    it('rejects /rpc without auth', async () => {
      const result = await tcpRequest(sharedPort, 'POST', '/rpc', { command: 'tool' })
      expect(result.status).toBe(401)
    })

    it('rejects /mcp without auth', async () => {
      const result = await tcpRequest(sharedPort, 'POST', '/mcp')
      expect(result.status).toBe(401)
    })

    it('accepts /mcp with auth token', async () => {
      const result = await tcpRequest(
        sharedPort,
        'POST',
        '/mcp',
        {
          jsonrpc: '2.0',
          id: 1,
          method: 'initialize',
          params: {
            protocolVersion: '2025-06-18',
            capabilities: {},
            clientInfo: { name: 'smoke-test', version: '0.0.0' }
          }
        },
        {
          accept: 'application/json, text/event-stream',
          Authorization: 'Bearer test-token-123'
        }
      )
      expect(result.status).toBe(200)
    })
  })

  if (isUnix) {
    describe('Unix domain socket endpoint', () => {
      it('responds to /health via socket', async () => {
        if (!handle) throw new Error('Server handle not initialized')
        const socketPath = handle.socketPath
        expect(socketPath).toBeTruthy()
        if (!socketPath) throw new Error('socketPath is null')
        const result = await socketRequest(socketPath, 'GET', '/health')
        expect(result.status).toBe(200)
        const health = result.data as HealthResponse
        expect(health.version).toBeTruthy()
      })

      it('socket file has restrictive permissions', async () => {
        if (!handle) throw new Error('Server handle not initialized')
        const socketPath = handle.socketPath
        expect(socketPath).toBeTruthy()
        if (!socketPath) throw new Error('socketPath is null')
        const info = await stat(socketPath)
        const mode = info.mode & 0o777
        expect(mode).toBe(0o600)
      })
    })
  }

  describe('Discovery', () => {
    it('writes a discovery file matching the running server', async () => {
      const { getDiscoveryPath } = await import('#mcp/transport/paths')
      const discoveryPath = await getDiscoveryPath()
      const file = Bun.file(discoveryPath)
      expect(await file.exists()).toBe(true)
      const info = expectDefined(parseDiscoveryInfo(await file.text()), 'discovery file')
      expect(info.pid).toBe(process.pid)
      expect(info.httpPort).toBe(handle?.httpPort ?? 0)
      expect(info.socketPath).toBe(handle?.socketPath ?? null)
      expect(info.version).toBeTruthy()
      expect(info.authToken).toBe('test-token-123')
    })
  })
})

// ---------------------------------------------------------------------------
// Streamable HTTP transport
// ---------------------------------------------------------------------------

describe('MCP Streamable HTTP transport', () => {
  const headers = {
    Authorization: `Bearer ${TEST_AUTH_TOKEN}`,
    accept: 'application/json, text/event-stream',
    'content-type': 'application/json'
  }
  const init = {
    jsonrpc: '2.0',
    id: 1,
    method: 'initialize',
    params: {
      protocolVersion: '2025-06-18',
      capabilities: {},
      clientInfo: { name: 'session-regression', version: '1' }
    }
  }

  test('an invalid stdio root cannot evict an idle session', async () => {
    const handle = await startServer({
      httpPort: 0,
      withTcp: true,
      socketPath: testSocketPath(),
      authToken: TEST_AUTH_TOKEN,
      mcpRoot: process.cwd()
    })
    const url = 'http://127.0.0.1:' + handle.httpPort + '/mcp'
    const body = JSON.stringify(init)
    try {
      const ids: string[] = []
      for (let i = 0; i < 10; i++) {
        const opened = await fetch(url, { method: 'POST', headers, body })
        ids.push(expectDefined(opened.headers.get('mcp-session-id') ?? undefined, 'session id'))
        await opened.text()
      }
      const denied = await fetch(url, {
        method: 'POST',
        body,
        headers: {
          ...headers,
          'x-openpencil-stdio': '1',
          'x-openpencil-root': encodeURIComponent(join(process.cwd(), '..'))
        }
      })
      expect(denied.status).toBe(403)
      for (const id of ids) {
        const removed = await fetch(url, {
          method: 'DELETE',
          headers: { ...headers, 'mcp-session-id': id }
        })
        expect(removed.status).toBe(200)
      }
    } finally {
      await handle.close()
    }
  })

  test('failed requests cannot exhaust sessions, and concurrent sessions never exceed the cap', async () => {
    const handle = await startServer({
      httpPort: 0,
      withTcp: true,
      socketPath: testSocketPath(),
      authToken: TEST_AUTH_TOKEN,
      mcpRoot: null
    })
    const url = `http://127.0.0.1:${handle.httpPort}/mcp`
    try {
      for (let i = 0; i < 12; i++) {
        for (const method of ['PUT', 'PATCH', 'HEAD']) {
          const response = await fetch(url, { method, headers })
          expect(response.status).toBe(405)
          expect(response.headers.get('allow')).toBe('GET, POST, DELETE')
          await response.text()
        }
        expect((await fetch(url, { headers })).status).toBe(400)
        for (const body of [
          '{invalid',
          JSON.stringify({ jsonrpc: '2.0', id: 1, method: 'ping' }),
          JSON.stringify({ ...init, params: { protocolVersion: 42 } })
        ]) {
          const response = await fetch(url, { method: 'POST', headers, body })
          expect([200, 400]).toContain(response.status)
          await response.text()
        }
      }
      const responses = await Promise.all(
        Array.from({ length: 12 }, () =>
          fetch(url, {
            method: 'POST',
            headers,
            body: JSON.stringify(init)
          })
        )
      )
      // A session that had answered and sat idle makes room for one still opening; one refused
      // came while every session was still opening, and says when to try again.
      for (const response of responses) {
        expect([200, 503]).toContain(response.status)
        if (response.status === 503) expect(response.headers.get('retry-after')).toBe('5')
      }
      // A probe without an ID still cannot allocate, even at capacity.
      expect((await fetch(url, { headers })).status).toBe(400)
      expect((await fetch(url, { method: 'PUT', headers })).status).toBe(405)
      const live: number[] = []
      for (const response of responses) {
        const sessionId = response.headers.get('mcp-session-id')
        await response.text()
        if (!sessionId) continue
        const deleted = await fetch(url, {
          method: 'DELETE',
          headers: { ...headers, 'Mcp-Session-Id': sessionId }
        })
        // A session that made room for another is gone already.
        expect([200, 404]).toContain(deleted.status)
        if (deleted.status === 200) live.push(deleted.status)
      }
      expect(live.length).toBeGreaterThan(0)
      expect(live.length).toBeLessThanOrEqual(10)
      const reconnected = await fetch(url, { method: 'POST', headers, body: JSON.stringify(init) })
      expect(reconnected.status).toBe(200)
      await reconnected.text()
    } finally {
      await handle.close()
    }
  })

  test('returns JSON responses for request/response calls', async () => {
    if (isUnix) await mkdir(SOCKET_DIR, { recursive: true })
    const handle = await startServer({
      httpPort: 0,
      withTcp: true,
      socketPath: testSocketPath(),
      authToken: TEST_AUTH_TOKEN,
      enableEval: false,
      mcpRoot: null
    })

    const httpPort = handle.httpPort
    if (!httpPort) {
      await handle.close()
      throw new Error('withTcp: true did not produce an HTTP port')
    }

    try {
      const response = await fetch(`http://127.0.0.1:${httpPort}/mcp`, {
        method: 'POST',
        headers: {
          accept: 'application/json, text/event-stream',
          'content-type': 'application/json',
          Authorization: `Bearer ${TEST_AUTH_TOKEN}`
        },
        body: JSON.stringify({
          jsonrpc: '2.0',
          id: 1,
          method: 'initialize',
          params: {
            protocolVersion: '2025-06-18',
            capabilities: {},
            clientInfo: { name: 'raw-test', version: '0.0.0' }
          }
        })
      })

      expect(response.status).toBe(200)
      expect(response.headers.get('content-type')).toContain('application/json')
      expect(response.headers.get('content-type')).not.toContain('text/event-stream')
    } finally {
      await handle.close()
    }
  })
})

// ---------------------------------------------------------------------------
// WebSocket stdio bridge routing
// ---------------------------------------------------------------------------

describe('MCP WebSocket stdio bridge routing', () => {
  test('forwards stdio client requests to the registered desktop app', async () => {
    if (isUnix) await mkdir(SOCKET_DIR, { recursive: true })
    const authToken = 'bridge-test-token'
    const handle = await startServer({
      httpPort: 0,
      withTcp: true,
      socketPath: testSocketPath(),
      authToken,
      enableEval: false,
      mcpRoot: null
    })

    let browser: MockBrowser | undefined
    let clientWs: WebSocket | undefined
    try {
      const httpPort = handle.httpPort
      if (!httpPort) throw new Error('withTcp: true did not produce an HTTP port')

      const graph = new SceneGraph()
      browser = await connectMockBrowser(httpPort, graph, authToken)
      await waitForBrowserRegistration(httpPort)
      clientWs = await openWs(`ws://127.0.0.1:${httpPort}`, authToken)

      const register = await readWsJSON(clientWs, registerMessageSchema)
      expect(register.type).toBe('register')
      expect(register.token).toBeNull()

      clientWs.send(
        JSON.stringify({
          type: 'request',
          id: 'stdio-1',
          command: 'tool',
          args: { name: 'get_current_page', args: {} }
        })
      )
      const response = await readNextResponse(clientWs, responseMessageSchema)

      expect(response.type).toBe('response')
      expect(response.id).toBe('stdio-1')
      expect(response.ok).toBe(true)
      expect(response.result?.name).toBe('Page 1')
      expect(browser.requests.at(-1)?.command).toBe('tool')
    } finally {
      clientWs?.close()
      browser?.close()
      await handle.close()
    }
  })

  test('returns a disconnected response after waiting when no app is registered', async () => {
    if (isUnix) await mkdir(SOCKET_DIR, { recursive: true })
    const handle = await startServer({
      httpPort: 0,
      withTcp: true,
      socketPath: testSocketPath(),
      authToken: 'bridge-test-token',
      enableEval: false,
      mcpRoot: null,
      appWaitTimeoutMs: 50
    })

    let clientWs: WebSocket | undefined
    try {
      const httpPort = handle.httpPort
      if (!httpPort) throw new Error('withTcp: true did not produce an HTTP port')

      clientWs = await openWs(`ws://127.0.0.1:${httpPort}`, 'bridge-test-token')

      const register = await readWsJSON(clientWs, registerMessageSchema)
      expect(register.type).toBe('register')

      clientWs.send(
        JSON.stringify({
          type: 'request',
          id: 'stdio-no-app',
          command: 'tool',
          args: { name: 'get_current_page', args: {} }
        })
      )
      const response = await readNextResponse(clientWs, responseMessageSchema, 15_000)

      expect(response.type).toBe('response')
      expect(response.id).toBe('stdio-no-app')
      expect(response.ok).toBe(false)
      expect(response.error).toContain('OpenPencil app is not connected')
    } finally {
      clientWs?.close()
      await handle.close()
    }
  }, 20_000)

  test('notifies already-connected stdio clients when the desktop app registers later', async () => {
    if (isUnix) await mkdir(SOCKET_DIR, { recursive: true })
    const authToken = 'bridge-test-token'
    const handle = await startServer({
      httpPort: 0,
      withTcp: true,
      socketPath: testSocketPath(),
      authToken,
      enableEval: false,
      mcpRoot: null
    })

    let clientWs: WebSocket | undefined
    let browser: MockBrowser | undefined
    try {
      const httpPort = handle.httpPort
      if (!httpPort) throw new Error('withTcp: true did not produce an HTTP port')

      clientWs = await openWs(`ws://127.0.0.1:${httpPort}`, authToken)
      const graph = new SceneGraph()

      const initialRegister = await readWsJSON(clientWs, registerMessageSchema)
      expect(initialRegister.type).toBe('register')
      expect(initialRegister.token).toBeNull()

      const broadcastPromise = readWsJSON(clientWs, registerMessageSchema, 3_000)
      browser = await connectMockBrowser(httpPort, graph, authToken)
      const broadcastRegister = await broadcastPromise
      expect(broadcastRegister.type).toBe('register')
      expect(broadcastRegister.token).toBeNull()
    } finally {
      clientWs?.close()
      browser?.close()
      await handle.close()
    }
  })

  test('pending request succeeds when browser connects during the wait', async () => {
    if (isUnix) await mkdir(SOCKET_DIR, { recursive: true })
    const authToken = 'bridge-test-token'
    const handle = await startServer({
      httpPort: 0,
      withTcp: true,
      socketPath: testSocketPath(),
      authToken,
      enableEval: false,
      mcpRoot: null
    })

    let clientWs: WebSocket | undefined
    let browser: MockBrowser | undefined
    try {
      const httpPort = handle.httpPort
      if (!httpPort) throw new Error('withTcp: true did not produce an HTTP port')

      clientWs = await openWs(`ws://127.0.0.1:${httpPort}`, authToken)
      const ws = clientWs

      const initReg = await readWsJSON(ws, registerMessageSchema)
      expect(initReg.type).toBe('register')

      const requestPromise = (async () => {
        ws.send(
          JSON.stringify({
            type: 'request',
            id: 'wait-test-1',
            command: 'tool',
            args: { name: 'get_current_page', args: {} }
          })
        )
        return readNextResponse(ws, responseMessageSchema, 15_000)
      })()

      await new Promise<void>((r) => {
        setTimeout(r, 500)
      })
      const graph = new SceneGraph()
      browser = await connectMockBrowser(httpPort, graph, authToken)

      const response = await requestPromise
      expect(response.type).toBe('response')
      expect(response.id).toBe('wait-test-1')
      expect(response.ok).toBe(true)
      expect(response.result?.name).toBe('Page 1')
    } finally {
      clientWs?.close()
      browser?.close()
      await handle.close()
    }
  }, 20_000)

  test('routes new requests to the latest registered desktop app after reconnect', async () => {
    if (isUnix) await mkdir(SOCKET_DIR, { recursive: true })
    const authToken = 'bridge-test-token'
    const handle = await startServer({
      httpPort: 0,
      withTcp: true,
      socketPath: testSocketPath(),
      authToken,
      enableEval: false,
      mcpRoot: null
    })

    let clientWs: WebSocket | undefined
    let secondBrowser: MockBrowser | undefined
    try {
      const httpPort = handle.httpPort
      if (!httpPort) throw new Error('withTcp: true did not produce an HTTP port')

      const waitForHealth = async (
        predicate: (status: string) => boolean,
        timeoutMs = 2000
      ): Promise<{ status: string }> => {
        const sleep = (ms: number) =>
          new Promise<void>((resolve) => {
            setTimeout(resolve, ms)
          })
        const start = Date.now()
        let last: { status: string } = { status: 'unknown' }
        while (Date.now() - start < timeoutMs) {
          const r = await fetch(`http://127.0.0.1:${httpPort}/health`)
          last = await readHealth(r)
          if (predicate(last.status)) return last
          await sleep(25)
        }
        throw new Error(
          `Health predicate never matched within ${timeoutMs}ms (last status: ${last.status})`
        )
      }

      const firstGraph = new SceneGraph()
      const firstBrowser = await connectMockBrowser(httpPort, firstGraph, authToken)
      await waitForHealth((s) => s === 'ok')
      firstBrowser.close()

      await waitForHealth((s) => s === 'no_app')

      const secondGraph = new SceneGraph()
      secondBrowser = await connectMockBrowser(httpPort, secondGraph, authToken)
      const browser2 = secondBrowser
      await waitForHealth((s) => s === 'ok')

      clientWs = await openWs(`ws://127.0.0.1:${httpPort}`, authToken)
      const ws = clientWs

      const initReg = await readWsJSON(ws, registerMessageSchema)
      expect(initReg.type).toBe('register')
      expect(initReg.token).toBeNull()

      ws.send(
        JSON.stringify({
          type: 'request',
          id: 'stdio-after-reconnect',
          command: 'tool',
          args: { name: 'get_current_page', args: {} }
        })
      )
      const response = await readNextResponse(ws, responseMessageSchema)

      expect(response.type).toBe('response')
      expect(response.id).toBe('stdio-after-reconnect')
      expect(response.ok).toBe(true)
      expect(browser2.requests.at(-1)?.command).toBe('tool')
    } finally {
      clientWs?.close()
      secondBrowser?.close()
      await handle.close()
    }
  }, 10000)
})
