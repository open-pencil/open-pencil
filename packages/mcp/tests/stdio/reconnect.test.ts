import { afterEach, describe, expect, test } from 'bun:test'
import { existsSync } from 'node:fs'
import { mkdir, rm, unlink } from 'node:fs/promises'
import type { Server } from 'node:http'
import { tmpdir } from 'node:os'
import { join } from 'node:path'

import { createDeferred } from '@open-pencil/std/async'
import { DEADLINE_MS, withDeadline } from '@open-pencil/std/timing'

import { getDiscoveryPath } from '#mcp/transport/paths'

import {
  closeMockServer,
  createMockMCPServer,
  createReadyBridge,
  INITIALIZE,
  LIST,
  mockServerPort,
  namedSession,
  writeMockDiscovery,
  type StdioBridge
} from '../helpers/bridge'

const isUnix = process.platform !== 'win32'
const TEST_DIR = join(tmpdir(), `op-mcp-reconnect-${process.pid}`)
const SOCKET_PATH = join(TEST_DIR, 'mcp-test.sock')
const SOCKET_PATH_2 = join(TEST_DIR, 'mcp-test-v2.sock')
const AUTH_TOKEN = 'test-reconnect-token'

describe('stdio-bridge transport reconnection', () => {
  const origSocketEnv = process.env.OPENPENCIL_MCP_SOCKET

  afterEach(async () => {
    if (origSocketEnv === undefined) {
      delete process.env.OPENPENCIL_MCP_SOCKET
    } else {
      process.env.OPENPENCIL_MCP_SOCKET = origSocketEnv
    }
    try {
      const discoveryPath = await getDiscoveryPath()
      if (existsSync(discoveryPath)) await unlink(discoveryPath)
    } catch {
      void 0 // best-effort cleanup
    }
    await rm(TEST_DIR, { recursive: true, force: true })
  })

  test.skipIf(!isUnix)(
    'rediscovers the socket without replaying an unanswered mutation',
    async () => {
      await mkdir(TEST_DIR, { recursive: true })
      let oldPosts = 0
      let newPosts = 0
      let server1: Server | null = null
      let server2: Server | null = null
      let bridge: StdioBridge | null = null
      try {
        await writeMockDiscovery(SOCKET_PATH, AUTH_TOKEN)
        server1 = await createMockMCPServer(SOCKET_PATH, {
          mcp(req, res) {
            oldPosts++
            if (req.headers['mcp-session-id']) req.socket.destroy()
            else
              res
                .setHeader('mcp-session-id', 'one')
                .end(JSON.stringify({ jsonrpc: '2.0', id: 1, result: {} }))
          }
        })
        const reconnected = createDeferred<boolean>()
        bridge = await createReadyBridge({
          reconnectDelayMs: 20,
          onReconnect: () => reconnected.resolve(true)
        })
        await bridge.forwardMCP(INITIALIZE, {})
        server2 = await createMockMCPServer(SOCKET_PATH_2, {
          mcp(_req, res) {
            newPosts++
            res.end(JSON.stringify({ jsonrpc: '2.0', id: 3, result: { tools: [] } }))
          }
        })
        await writeMockDiscovery(SOCKET_PATH_2, AUTH_TOKEN)
        await expect(
          bridge.forwardMCP(
            { jsonrpc: '2.0', id: 2, method: 'tools/call', params: { name: 'undo' } },
            {}
          )
        ).rejects.toThrow()
        await reconnected.promise
        expect([oldPosts, newPosts]).toEqual([2, 0])
        await expect(
          bridge.forwardMCP({ jsonrpc: '2.0', id: 3, method: 'tools/list' }, {})
        ).resolves.toMatchObject({ result: { tools: [] } })
        expect(newPosts).toBe(1)
      } finally {
        bridge?.close()
        await closeMockServer(server1, SOCKET_PATH)
        await closeMockServer(server2, SOCKET_PATH_2)
      }
    }
  )

  test.skipIf(!isUnix)('falls back to TCP when the discovered socket is unavailable', async () => {
    let tcpServer: Server | null = null
    let bridge: StdioBridge | null = null
    try {
      tcpServer = await createMockMCPServer({ host: '127.0.0.1' }, namedSession('tcp', AUTH_TOKEN))
      await writeMockDiscovery(SOCKET_PATH, AUTH_TOKEN, mockServerPort(tcpServer))
      bridge = await createReadyBridge({ reconnectDelayMs: 20 })
      expect(await bridge.forwardMCP(INITIALIZE, {})).toMatchObject({ result: { server: 'tcp' } })
    } finally {
      bridge?.close()
      await closeMockServer(tcpServer)
    }
  })

  // The bridge is told `socketPath`, or finds the server through the discovery file. The server
  // restarts at `restartedAt`, while the discovery file names `discovered` from then on.
  test.skipIf(!isUnix).each([
    {
      name: 'after server restart on the same explicit socket path',
      socketPath: SOCKET_PATH,
      discovered: SOCKET_PATH,
      restartedAt: SOCKET_PATH
    },
    {
      name: 'at an auto-discovered socket path refreshed after transport reset',
      socketPath: undefined,
      discovered: SOCKET_PATH,
      restartedAt: SOCKET_PATH
    },
    {
      name: 'at an explicit socket path discovery never overwrites',
      socketPath: SOCKET_PATH,
      discovered: SOCKET_PATH_2,
      restartedAt: SOCKET_PATH
    },
    {
      name: 'at a CHANGED auto-discovered socket path after transport reset',
      socketPath: undefined,
      discovered: SOCKET_PATH_2,
      restartedAt: SOCKET_PATH_2
    }
  ])('reconnects $name', async ({ socketPath, discovered, restartedAt }) => {
    let server1: Server | null = null
    let server2: Server | null = null
    let bridge: StdioBridge | null = null
    try {
      await mkdir(TEST_DIR, { recursive: true })
      await writeMockDiscovery(SOCKET_PATH, AUTH_TOKEN)
      process.env.OPENPENCIL_MCP_SOCKET = SOCKET_PATH
      server1 = await createMockMCPServer(SOCKET_PATH, namedSession('first', AUTH_TOKEN))
      const reconnected = createDeferred<boolean>()
      bridge = await createReadyBridge({
        socketPath,
        authToken: AUTH_TOKEN,
        reconnectDelayMs: 20,
        onReconnect: () => reconnected.resolve(true)
      })
      await bridge.forwardMCP(INITIALIZE, {})
      expect(await bridge.forwardMCP(LIST, {})).toMatchObject({ result: { server: 'first' } })

      await closeMockServer(server1, SOCKET_PATH)
      server1 = null
      await expect(bridge.forwardMCP(LIST, {})).rejects.toThrow()

      await writeMockDiscovery(discovered, AUTH_TOKEN)
      server2 = await createMockMCPServer(restartedAt, namedSession('second', AUTH_TOKEN))
      await withDeadline(DEADLINE_MS.request, () => reconnected.promise)
      expect(await bridge.forwardMCP(LIST, {})).toMatchObject({ result: { server: 'second' } })
    } finally {
      bridge?.close()
      await closeMockServer(server1, SOCKET_PATH)
      await closeMockServer(server2, restartedAt)
    }
  })
})
