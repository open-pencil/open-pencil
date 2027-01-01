import { afterAll, afterEach, beforeAll, describe, expect, test } from 'bun:test'
import { mkdir, rm } from 'node:fs/promises'
import type { Server, ServerResponse } from 'node:http'
import { tmpdir } from 'node:os'
import { join } from 'node:path'

import { createDeferred } from '@open-pencil/std/async'
import { DEADLINE_MS, withDeadline } from '@open-pencil/std/timing'

import {
  closeMockServer,
  createMockMCPServer,
  createReadyBridge,
  INITIALIZE,
  LIST,
  namedSession,
  writeMockDiscovery,
  type StdioBridge
} from '../helpers/bridge'

const TEST_DIR = join(tmpdir(), `openpencil-test-stdio-auth-${process.pid}`)
const TEST_SOCKET = join(TEST_DIR, 'mcp-test.sock')
const TEST_DISCOVERY_PATH = join(TEST_DIR, 'test-mcp.json')
const AUTH_TOKEN = 'test-auto-token'

const isUnix = process.platform !== 'win32'

describe.skipIf(!isUnix)('MCP stdio authentication', () => {
  let httpServer: Server | null = null
  let bridges: StdioBridge[] = []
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
    for (const bridge of bridges) bridge.close()
    bridges = []
    await closeMockServer(httpServer)
    httpServer = null
    if (origSocketEnv === undefined) {
      delete process.env.OPENPENCIL_MCP_SOCKET
    } else {
      process.env.OPENPENCIL_MCP_SOCKET = origSocketEnv
    }
    await rm(TEST_DIR, { recursive: true, force: true })
  })

  test('auto-discovers auth token from discovery file', async () => {
    await mkdir(TEST_DIR, { recursive: true })
    await writeMockDiscovery(TEST_SOCKET, AUTH_TOKEN)
    process.env.OPENPENCIL_MCP_SOCKET = TEST_SOCKET
    const server = namedSession('one', AUTH_TOKEN)
    httpServer = await createMockMCPServer(TEST_SOCKET, server)
    const bridge = await createReadyBridge({ socketPath: TEST_SOCKET })
    bridges.push(bridge)

    expect(await bridge.forwardMCP(INITIALIZE, {})).toMatchObject({ result: { server: 'one' } })
    expect(server.statuses).toEqual([200])
  })

  test('401 with auto-discovered token retries with the rotated one', async () => {
    await mkdir(TEST_DIR, { recursive: true })
    await writeMockDiscovery(TEST_SOCKET, AUTH_TOKEN)
    process.env.OPENPENCIL_MCP_SOCKET = TEST_SOCKET
    const server = namedSession('one', 'rotated')
    httpServer = await createMockMCPServer(TEST_SOCKET, server)
    const bridge = await createReadyBridge({ socketPath: TEST_SOCKET })
    bridges.push(bridge)
    await writeMockDiscovery(TEST_SOCKET, 'rotated')

    expect(await bridge.forwardMCP(INITIALIZE, {})).toMatchObject({ result: { server: 'one' } })
    expect(server.statuses).toEqual([401, 200])
  })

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
    const bridge = await createReadyBridge({
      socketPath: TEST_SOCKET,
      authToken: AUTH_TOKEN,
      reconnectDelayMs: 20,
      onReconnect: () => connected.resolve(true)
    })
    bridges.push(bridge)
    await bridge.forwardMCP(INITIALIZE, {})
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
    const bridge = await createReadyBridge({ socketPath: TEST_SOCKET })
    bridges.push(bridge)
    const init = () => bridge.forwardMCP(INITIALIZE, {})
    await init()
    await writeMockDiscovery(TEST_SOCKET, 'rotated')
    const checking = init()
    const response = await withDeadline(DEADLINE_MS.probe, () => held.promise)
    try {
      await bridge.forwardMCP(LIST, {})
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
    const bridge = await createReadyBridge({ socketPath: TEST_SOCKET })
    bridges.push(bridge)
    await bridge.forwardMCP(INITIALIZE, {})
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
      const bridge = await createReadyBridge({ socketPath: TEST_SOCKET })
      bridges.push(bridge)
      await bridge.forwardMCP(INITIALIZE, {
        'x-openpencil-stdio': '1',
        'x-openpencil-scope': 'selection'
      })
      replaced = true
      if (status === 401) await writeMockDiscovery(TEST_SOCKET, 'rotated')
      await expect(bridge.forwardMCP(LIST, {})).rejects.toThrow(
        'Update the OpenPencil MCP HTTP server'
      )
      expect(replacementPosts).toBe(1)
    }
  )

  test('401 with explicit auth token surfaces error immediately (no retry)', async () => {
    await mkdir(TEST_DIR, { recursive: true })
    await writeMockDiscovery(TEST_SOCKET, AUTH_TOKEN)
    process.env.OPENPENCIL_MCP_SOCKET = TEST_SOCKET
    const server = namedSession('one', AUTH_TOKEN)
    httpServer = await createMockMCPServer(TEST_SOCKET, server)
    const bridge = await createReadyBridge({
      socketPath: TEST_SOCKET,
      authToken: 'wrong-token',
      reconnectDelayMs: 500
    })
    bridges.push(bridge)

    await expect(bridge.forwardMCP(INITIALIZE, {})).rejects.toThrow('HTTP 401')
    expect(server.statuses).toEqual([401])
  })

  test('explicit auth token is NOT overridden by discovery file', async () => {
    await mkdir(TEST_DIR, { recursive: true })
    await writeMockDiscovery(TEST_SOCKET, 'discovery-token-unused')
    process.env.OPENPENCIL_MCP_SOCKET = TEST_SOCKET
    const server = namedSession('one', 'explicit-token')
    httpServer = await createMockMCPServer(TEST_SOCKET, server)
    const bridge = await createReadyBridge({
      socketPath: TEST_SOCKET,
      authToken: 'explicit-token',
      reconnectDelayMs: 500
    })
    bridges.push(bridge)

    expect(await bridge.forwardMCP(INITIALIZE, {})).toMatchObject({ result: { server: 'one' } })
    expect(server.statuses).toEqual([200])
  })
})
