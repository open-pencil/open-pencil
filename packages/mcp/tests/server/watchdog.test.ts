import { afterEach, beforeEach, describe, expect, jest, test } from 'bun:test'
import { access } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'

import { SceneGraph } from '@open-pencil/scene-graph'

import { startServer, type ServerHandle } from '#mcp/server'
import { getDiscoveryPath } from '#mcp/transport/paths'

import {
  connectMockBrowser,
  readHealthState,
  waitForHealthState,
  type MockBrowser
} from '../helpers/server'

// Issue #488: an MCP server spawned by the app but never claimed by one
// (renderer crash, forced reload) used to squat its port forever with a
// stale discovery file. appAttachTimeoutMs closes such a server automatically.
//
// The watchdog runs on fake timers, so each test ends the grace period itself and waits for what
// the server reports, never for wall-clock time.

const TEST_AUTH_TOKEN = 'test-auth-token'
let testCounter = 0

function testSocketPath(): string | null {
  if (process.platform === 'win32') return null
  return join(tmpdir(), `openpencil-test-watchdog-${process.pid}-${++testCounter}.sock`)
}

async function fileExists(path: string): Promise<boolean> {
  return access(path)
    .then(() => true)
    .catch(() => false)
}

function startWatchedServer(appAttachTimeoutMs: number): Promise<ServerHandle> {
  return startServer({
    httpPort: 0,
    withTcp: true,
    socketPath: testSocketPath(),
    authToken: TEST_AUTH_TOKEN,
    enableEval: false,
    mcpRoot: null,
    appAttachTimeoutMs
  })
}

function connectApp(port: number): Promise<MockBrowser> {
  return connectMockBrowser(port, new SceneGraph(), TEST_AUTH_TOKEN)
}

async function disconnectApp(port: number, app: MockBrowser): Promise<void> {
  app.close()
  await waitForHealthState(port, 'no_app')
}

describe('MCP app-attach watchdog', () => {
  let handle: ServerHandle | null = null

  beforeEach(() => {
    jest.useFakeTimers()
  })

  afterEach(async () => {
    jest.useRealTimers()
    await handle?.close().catch(() => undefined)
    handle = null
  })

  test('closes the server and removes its discovery file when no app registers in time', async () => {
    handle = await startWatchedServer(50)
    const port = handle.httpPort
    const discoveryPath = await getDiscoveryPath()
    expect(await fileExists(discoveryPath)).toBe(true)

    jest.advanceTimersByTime(49)
    expect(await readHealthState(port)).toBe('no_app')

    jest.advanceTimersByTime(1)
    await waitForHealthState(port, 'unreachable')
    expect(await fileExists(discoveryPath)).toBe(false)

    handle = null // already closed by the watchdog — afterEach must not double-close
  })

  test('keeps a registered app alive past the initial grace period', async () => {
    handle = await startWatchedServer(100)
    const port = handle.httpPort

    const app = await connectApp(port)
    try {
      jest.advanceTimersByTime(1_000)
      expect(await readHealthState(port)).toBe('ok')
    } finally {
      app.close()
    }
  })

  test('closes the server after a registered app disconnects for the grace period', async () => {
    handle = await startWatchedServer(75)
    const port = handle.httpPort

    await disconnectApp(port, await connectApp(port))

    jest.advanceTimersByTime(74)
    expect(await readHealthState(port)).toBe('no_app')

    jest.advanceTimersByTime(1)
    await waitForHealthState(port, 'unreachable')
    handle = null
  })

  test('cancels pending shutdown when the app reconnects', async () => {
    handle = await startWatchedServer(150)
    const port = handle.httpPort

    await disconnectApp(port, await connectApp(port))
    jest.advanceTimersByTime(149)

    const app = await connectApp(port)
    try {
      jest.advanceTimersByTime(1_000)
      expect(await readHealthState(port)).toBe('ok')
    } finally {
      app.close()
    }
  })

  test('rejects timer values that cannot be represented safely', async () => {
    await expect(
      startServer({ appAttachTimeoutMs: 2_147_483_648, socketPath: testSocketPath() })
    ).rejects.toThrow('appAttachTimeoutMs must be in the range 0–2147483647')
    await expect(
      startServer({ appAttachTimeoutMs: Number.POSITIVE_INFINITY, socketPath: testSocketPath() })
    ).rejects.toThrow('appAttachTimeoutMs must be a safe integer')
  })
})
