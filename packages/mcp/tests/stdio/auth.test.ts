import { afterAll, afterEach, beforeAll, describe, expect, test } from 'bun:test'
import { existsSync } from 'node:fs'
import { mkdir, rm, writeFile, unlink } from 'node:fs/promises'
import { createServer, type RequestListener, type Server, type ServerResponse } from 'node:http'
import { tmpdir } from 'node:os'
import { join } from 'node:path'

import { createDeferred } from '@open-pencil/std/async'
import { DEADLINE_MS, withDeadline } from '@open-pencil/std/timing'

import { createStdioRPCBridge } from '#mcp/stdio/bridge'

const TEST_DIR = join(tmpdir(), `openpencil-test-stdio-auth-${process.pid}`)
const TEST_SOCKET = join(TEST_DIR, 'mcp-test.sock')
const TEST_DISCOVERY_PATH = join(TEST_DIR, 'test-mcp.json')
const AUTH_TOKEN = 'test-auto-token'

/**
 * Writes a mock discovery file at the test-isolated discovery path so the
 * bridge's readDiscoveryFile() finds it without touching the developer's
 * real mcp.json.
 */
async function writeMockDiscovery(
  socketPath: string,
  authToken: string | null,
  httpPort: number = 0
): Promise<void> {
  await writeFile(
    TEST_DISCOVERY_PATH,
    JSON.stringify({
      pid: process.pid,
      socketPath,
      httpPort,
      authRequired: authToken !== null,
      authToken,
      version: '0.1.0-test',
      startedAt: new Date().toISOString()
    }),
    'utf-8'
  )
}

/**
 * Creates and starts a minimal HTTP server on a Unix socket that
 * mimics the MCP server's health and RPC endpoints.
 */
function createMockMCPServer(
  socketPath: string,
  options: {
    /** Auth token required for /rpc. null = no auth needed. */
    authToken?: string | null
    /** When true, the first /rpc request returns 401 regardless of auth. */
    firstRPCFailsWith401?: boolean
    interceptHealth?: (res: ServerResponse) => boolean
    sessionPolicy?: () => boolean | undefined
    mcp?: RequestListener
  } = {}
): Promise<Server> {
  const { authToken = null, firstRPCFailsWith401 = false } = options
  let rpcCount = 0

  return new Promise((resolve, reject) => {
    const server = createServer((req, res) => {
      // Health check — always succeeds
      if (req.url === '/health' && req.method === 'GET') {
        if (options.interceptHealth?.(res)) return
        res.writeHead(200, { 'Content-Type': 'application/json' })
        res.end(
          JSON.stringify({
            status: 'ok',
            stdioSessionPolicy: options.sessionPolicy
              ? options.sessionPolicy()
              : Boolean(options.mcp)
          })
        )
        return
      }

      if (req.url === '/mcp' && options.mcp) {
        options.mcp(req, res)
        return
      }

      // RPC endpoint
      if (req.url === '/rpc' && req.method === 'POST') {
        rpcCount++

        // Simulate first-call 401 for retry testing
        if (firstRPCFailsWith401 && rpcCount === 1) {
          res.writeHead(401)
          res.end(JSON.stringify({ error: 'Unauthorized' }))
          return
        }

        // Check auth
        const auth = req.headers.authorization
        if (authToken && auth !== `Bearer ${authToken}`) {
          res.writeHead(401)
          res.end(JSON.stringify({ error: 'bad auth' }))
          return
        }

        res.writeHead(200, { 'Content-Type': 'application/json' })
        res.end(JSON.stringify({ result: `ok-${rpcCount}` }))
        return
      }

      res.writeHead(404)
      res.end(JSON.stringify({ error: 'not found' }))
    })

    server.once('error', reject)
    server.listen(socketPath, () => {
      server.off('error', reject)
      resolve(server)
    })
  })
}

/**
 * Creates a stdio bridge and returns a Promise that resolves with the
 * bridge once its onReady callback fires (meaning health check passed
 * and ready=true). Rejects with a timeout if the bridge never becomes
 * ready.
 */
async function createBridgeAndWaitForReady(
  options: Parameters<typeof createStdioRPCBridge>[0]
): Promise<ReturnType<typeof createStdioRPCBridge>> {
  const { onReady: _ignored, ...rest } = options
  const TIMEOUT_MS = 5_000

  return new Promise((resolve, reject) => {
    let bridge: ReturnType<typeof createStdioRPCBridge> | null = null

    const timer = setTimeout(() => {
      bridge?.close()
      reject(new Error('Bridge never became ready'))
    }, TIMEOUT_MS)

    bridge = createStdioRPCBridge({
      ...rest,
      onReady: () => {
        clearTimeout(timer)
        resolve(bridge as ReturnType<typeof createStdioRPCBridge>)
      }
    })
  })
}

const isUnix = process.platform !== 'win32'

describe.skipIf(!isUnix)('MCP stdio authentication', () => {
  let httpServer: Server | null = null
  let bridges: Array<ReturnType<typeof createStdioRPCBridge>> = []
  const origSocketEnv = process.env.OPENPENCIL_MCP_SOCKET
  const origDiscoveryEnv = process.env.OPENPENCIL_MCP_DISCOVERY_PATH

  beforeAll(() => {
    process.env.OPENPENCIL_MCP_DISCOVERY_PATH = TEST_DISCOVERY_PATH
  })

  afterAll(() => {
    if (origDiscoveryEnv === undefined) {
      delete process.env.OPENPENCIL_MCP_DISCOVERY_PATH
    } else {
      process.env.OPENPENCIL_MCP_DISCOVERY_PATH = origDiscoveryEnv
    }
  })

  afterEach(async () => {
    for (const bridge of bridges) {
      try {
        bridge.close()
      } catch {
        void 0
      }
    }
    bridges = []
    if (httpServer) {
      await new Promise<void>((resolve) => {
        httpServer?.close(() => resolve())
      })
      httpServer = null
    }
    if (origSocketEnv === undefined) {
      delete process.env.OPENPENCIL_MCP_SOCKET
    } else {
      process.env.OPENPENCIL_MCP_SOCKET = origSocketEnv
    }
    try {
      if (existsSync(TEST_SOCKET)) await unlink(TEST_SOCKET)
    } catch {
      void 0
    }
    try {
      if (existsSync(TEST_DISCOVERY_PATH)) await unlink(TEST_DISCOVERY_PATH)
    } catch {
      void 0
    }
    await rm(TEST_DIR, { recursive: true, force: true })
  })

  test('auto-discovers auth token from discovery file', async () => {
    await mkdir(TEST_DIR, { recursive: true })

    // Set up infrastructure BEFORE creating the bridge, so its async
    // connect() succeeds on the first attempt.
    await writeMockDiscovery(TEST_SOCKET, AUTH_TOKEN)
    process.env.OPENPENCIL_MCP_SOCKET = TEST_SOCKET
    httpServer = await createMockMCPServer(TEST_SOCKET, { authToken: AUTH_TOKEN })

    // Bridge without explicit authToken — should auto-discover
    const bridge = await createBridgeAndWaitForReady({
      socketPath: TEST_SOCKET
    })
    bridges.push(bridge)

    const result = await bridge.sendRPC({ command: 'test' })
    expect(result).toEqual({ result: 'ok-1' })
  }, 10_000)

  test('401 with auto-discovered token retries transparently', async () => {
    await mkdir(TEST_DIR, { recursive: true })
    await writeMockDiscovery(TEST_SOCKET, AUTH_TOKEN)
    process.env.OPENPENCIL_MCP_SOCKET = TEST_SOCKET
    httpServer = await createMockMCPServer(TEST_SOCKET, {
      authToken: AUTH_TOKEN,
      firstRPCFailsWith401: true
    })

    const bridge = await createBridgeAndWaitForReady({
      socketPath: TEST_SOCKET
      // No authToken — auto-discovered
    })
    bridges.push(bridge)

    // The bridge is ready. sendRPC hits the server:
    //   Attempt 1 → 401 → bridge re-reads discovery, retries
    //   Attempt 2 → 200 with ok-2 (second call to /rpc)
    const result = await bridge.sendRPC({ command: 'test' })
    expect(result).toEqual({ result: 'ok-2' })
  }, 10_000)

  test('a late failure from a previous connection leaves the new transport ready', async () => {
    await mkdir(TEST_DIR, { recursive: true })
    const held = createDeferred<ServerResponse>()
    const connected = createDeferred<boolean>()
    let posts = 0
    httpServer = await createMockMCPServer(TEST_SOCKET, {
      mcp(_req, res) {
        posts++
        if (posts === 2) {
          held.resolve(res)
          return
        }
        if (posts === 3) {
          res.destroy()
          return
        }
        res.setHeader('mcp-session-id', 'session')
        res.end(JSON.stringify({ jsonrpc: '2.0', id: 1, result: {} }))
      }
    })
    const bridge = await createBridgeAndWaitForReady({
      socketPath: TEST_SOCKET,
      authToken: AUTH_TOKEN,
      reconnectDelayMs: 20,
      onReconnect: () => connected.resolve(true)
    })
    bridges.push(bridge)
    await bridge.forwardMCP(
      {
        jsonrpc: '2.0',
        id: 1,
        method: 'initialize',
        params: {
          protocolVersion: '2025-06-18',
          capabilities: {},
          clientInfo: { name: 'test', version: '1' }
        }
      },
      {}
    )
    const list = (id: number) => bridge.forwardMCP({ jsonrpc: '2.0', id, method: 'tools/list' }, {})
    const pending = list(2)
    const response = await withDeadline(DEADLINE_MS.probe, () => held.promise)
    try {
      await expect(list(3)).rejects.toThrow()
      await withDeadline(DEADLINE_MS.probe, () => connected.promise)
    } finally {
      response.destroy()
      await expect(pending).rejects.toThrow()
    }
    await list(4)
    expect(posts).toBe(4)
  })

  test('rechecks the policy when a concurrent request rotates the token mid-probe', async () => {
    await mkdir(TEST_DIR, { recursive: true })
    await writeMockDiscovery(TEST_SOCKET, AUTH_TOKEN)
    const held = createDeferred<ServerResponse>()
    let probes = 0
    httpServer = await createMockMCPServer(TEST_SOCKET, {
      interceptHealth(res) {
        if (++probes !== 3) return false
        held.resolve(res)
        return true
      },
      mcp(req, res) {
        if (!req.headers['mcp-session-id']) res.setHeader('mcp-session-id', 'session')
        else if (req.headers.authorization === 'Bearer ' + AUTH_TOKEN) {
          res.writeHead(401).end()
          return
        }
        res.end(JSON.stringify({ jsonrpc: '2.0', id: 1, result: {} }))
      }
    })
    const bridge = await createBridgeAndWaitForReady({ socketPath: TEST_SOCKET })
    bridges.push(bridge)
    const init = () =>
      bridge.forwardMCP(
        {
          jsonrpc: '2.0',
          id: 1,
          method: 'initialize',
          params: {
            protocolVersion: '2025-06-18',
            capabilities: {},
            clientInfo: { name: 'test', version: '1' }
          }
        },
        {}
      )
    await init()
    await writeMockDiscovery(TEST_SOCKET, 'rotated')
    const checking = init()
    const response = await withDeadline(DEADLINE_MS.probe, () => held.promise)
    try {
      await bridge.forwardMCP({ jsonrpc: '2.0', id: 2, method: 'tools/list' }, {})
    } finally {
      response.end('{}')
    }
    await checking
    expect(probes).toBe(5)
  })

  test('both in-flight requests retry when their shared token rotates', async () => {
    await mkdir(TEST_DIR, { recursive: true })
    await writeMockDiscovery(TEST_SOCKET, AUTH_TOKEN)
    let refused = 0
    let retried = 0
    let releaseFirst: (() => void) | undefined
    httpServer = await createMockMCPServer(TEST_SOCKET, {
      mcp(req, res) {
        if (!req.headers['mcp-session-id']) {
          res.setHeader('mcp-session-id', 'session')
        } else if (req.headers.authorization === `Bearer ${AUTH_TOKEN}`) {
          refused++
          const refuse = () => res.writeHead(401).end()
          if (refused === 1) releaseFirst = refuse
          else refuse()
          return
        } else if (req.headers.authorization === 'Bearer rotated') {
          retried++
          releaseFirst?.()
          releaseFirst = undefined
        } else {
          res.writeHead(403).end()
          return
        }
        res.end(JSON.stringify({ jsonrpc: '2.0', id: 1, result: {} }))
      }
    })
    const bridge = await createBridgeAndWaitForReady({ socketPath: TEST_SOCKET })
    bridges.push(bridge)
    await bridge.forwardMCP(
      {
        jsonrpc: '2.0',
        id: 1,
        method: 'initialize',
        params: {
          protocolVersion: '2025-06-18',
          capabilities: {},
          clientInfo: { name: 'test', version: '1' }
        }
      },
      {}
    )
    await writeMockDiscovery(TEST_SOCKET, 'rotated')
    await Promise.all(
      [2, 3].map((id) => bridge.forwardMCP({ jsonrpc: '2.0', id, method: 'tools/list' }, {}))
    )
    expect([refused, retried]).toEqual([2, 2])
  })

  test.each([401, 404])(
    'rejects a replacement without session policy after HTTP %i',
    async (status) => {
      await mkdir(TEST_DIR, { recursive: true })
      await writeMockDiscovery(TEST_SOCKET, AUTH_TOKEN)
      let replaced = false
      let replacementPosts = 0
      httpServer = await createMockMCPServer(TEST_SOCKET, {
        sessionPolicy: () => (replaced ? undefined : true),
        mcp(_req, res) {
          if (replaced) {
            replacementPosts++
            res.writeHead(status).end()
            return
          }
          res.setHeader('mcp-session-id', 'original')
          res.end(JSON.stringify({ jsonrpc: '2.0', id: 1, result: {} }))
        }
      })
      const bridge = await createBridgeAndWaitForReady({ socketPath: TEST_SOCKET })
      bridges.push(bridge)
      await bridge.forwardMCP(
        {
          jsonrpc: '2.0',
          id: 1,
          method: 'initialize',
          params: {
            protocolVersion: '2025-06-18',
            capabilities: {},
            clientInfo: { name: 'test', version: '1' }
          }
        },
        { 'x-openpencil-stdio': '1', 'x-openpencil-scope': 'selection' }
      )
      replaced = true
      if (status === 401) await writeMockDiscovery(TEST_SOCKET, 'rotated')
      await expect(
        bridge.forwardMCP({ jsonrpc: '2.0', id: 2, method: 'tools/list' }, {})
      ).rejects.toThrow('Update the OpenPencil MCP HTTP server')
      expect(replacementPosts).toBe(1)
    }
  )

  test('401 with explicit auth token surfaces error immediately (no retry)', async () => {
    await mkdir(TEST_DIR, { recursive: true })
    await writeMockDiscovery(TEST_SOCKET, AUTH_TOKEN)
    process.env.OPENPENCIL_MCP_SOCKET = TEST_SOCKET
    httpServer = await createMockMCPServer(TEST_SOCKET, { authToken: AUTH_TOKEN })

    // Bridge has EXPLICIT wrong token — 401 must surface immediately
    const bridge = await createBridgeAndWaitForReady({
      socketPath: TEST_SOCKET,
      authToken: 'wrong-token',
      reconnectDelayMs: 500
    })
    bridges.push(bridge)

    await expect(bridge.sendRPC({ command: 'test' })).rejects.toThrow(
      'Unauthorized: check OPENPENCIL_MCP_AUTH_TOKEN'
    )
  }, 10_000)

  test('explicit auth token is NOT overridden by discovery file', async () => {
    await mkdir(TEST_DIR, { recursive: true })
    await writeMockDiscovery(TEST_SOCKET, 'discovery-token-unused')
    process.env.OPENPENCIL_MCP_SOCKET = TEST_SOCKET
    httpServer = await createMockMCPServer(TEST_SOCKET, { authToken: 'explicit-token' })

    const bridge = await createBridgeAndWaitForReady({
      socketPath: TEST_SOCKET,
      authToken: 'explicit-token',
      reconnectDelayMs: 500
    })
    bridges.push(bridge)

    const result = await bridge.sendRPC({ command: 'test' })
    expect(result).toEqual({ result: 'ok-1' })
  }, 10_000)

  test('/rpc rejects unauthenticated requests when authToken is set', async () => {
    await mkdir(TEST_DIR, { recursive: true })
    await writeMockDiscovery(TEST_SOCKET, AUTH_TOKEN)
    process.env.OPENPENCIL_MCP_SOCKET = TEST_SOCKET
    httpServer = await createMockMCPServer(TEST_SOCKET, { authToken: AUTH_TOKEN })

    // Bridge with no explicit token — it auto-discovers from the discovery
    // file and should succeed because the discovery file has the correct token.
    // This verifies the /rpc 401 → retry → 200 flow indirectly.
    const bridge = await createBridgeAndWaitForReady({
      socketPath: TEST_SOCKET
    })
    bridges.push(bridge)

    const result = await bridge.sendRPC({ command: 'test' })
    expect(result).toEqual({ result: 'ok-1' })

    // Explicitly verify that a wrong-token bridge gets 401
    const badBridge = await createBridgeAndWaitForReady({
      socketPath: TEST_SOCKET,
      authToken: 'invalid-token',
      reconnectDelayMs: 500
    })
    bridges.push(badBridge)

    await expect(badBridge.sendRPC({ command: 'test' })).rejects.toThrow(
      'Unauthorized: check OPENPENCIL_MCP_AUTH_TOKEN'
    )
  }, 10_000)
})
