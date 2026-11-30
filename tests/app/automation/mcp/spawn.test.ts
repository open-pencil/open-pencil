import { afterEach, describe, expect, test, vi } from 'bun:test'

import { mcpClientToken } from '@open-pencil/mcp/tools'
import { fetchStub } from '@open-pencil/test-support/fetch'

import { getMCPClientToken } from '@/app/automation/mcp/client-token'
import { getAutomationHealthFailure } from '@/app/automation/mcp/health'
import {
  getAutomationAuthToken,
  getAutomationStartupFailure,
  readAutomationHealth,
  spawnMCPIfNeeded
} from '@/app/automation/mcp/spawn'

import { clearTauriMocks, installTauriMockWindow, mockTauriIPC } from '#tests/helpers/tauri/mocks'

const DISCOVERY_PATH = '/mock/home/.openpencil/mcp.json'
const DISCOVERY_JSON = JSON.stringify({
  pid: 1234,
  socketPath: '/mock/home/.openpencil/mcp.sock',
  httpPort: 7600,
  authRequired: true,
  authToken: 'discovery-token',
  version: '0.0.0-test',
  startedAt: new Date().toISOString()
})

afterEach(async () => {
  await clearTauriMocks()
  vi.restoreAllMocks()
  Reflect.deleteProperty(globalThis, 'window')
  Reflect.deleteProperty(globalThis, 'navigator')
  Reflect.deleteProperty(globalThis, 'location')
})

describe('MCP health probe diagnostics', () => {
  test('records a rejected token separately from an unreachable server', async () => {
    installTauriMockWindow()
    const reject = vi
      .spyOn(globalThis, 'fetch')
      .mockResolvedValue(new Response('', { status: 401 }))

    await expect(readAutomationHealth('stale-token')).resolves.toBeNull()
    expect(getAutomationHealthFailure()).toEqual({ code: 'rejected', detail: 'HTTP 401' })

    reject.mockResolvedValue(new Response('', { status: 500 }))
    await expect(readAutomationHealth('stale-token')).resolves.toBeNull()
    expect(getAutomationHealthFailure()).toEqual({ code: 'malformed', detail: 'HTTP 500' })

    reject.mockRejectedValue(new Error('connection refused'))
    await expect(readAutomationHealth('stale-token')).resolves.toBeNull()
    expect(getAutomationHealthFailure()).toEqual({
      code: 'unreachable',
      detail: expect.any(String)
    })
  })

  test('records an unexpected health payload and clears the failure on success', async () => {
    installTauriMockWindow()
    const fetchMock = vi
      .spyOn(globalThis, 'fetch')
      .mockResolvedValue(new Response(JSON.stringify({ unexpected: true }), { status: 200 }))

    await expect(readAutomationHealth()).resolves.toBeNull()
    expect(getAutomationHealthFailure()).toEqual({ code: 'malformed', detail: 'HTTP 200' })

    fetchMock.mockResolvedValue(
      new Response(JSON.stringify({ status: 'ok', version: '0.0.0-test' }), { status: 200 })
    )
    await expect(readAutomationHealth()).resolves.toMatchObject({ status: 'ok' })
    expect(getAutomationHealthFailure()).toBeNull()
  })
})

describe('Tauri MCP spawning', () => {
  test('retains an early startup failure for MCP-dependent features', async () => {
    installTauriMockWindow()
    Object.assign(globalThis.window, { location: { origin: 'tauri://localhost' } })
    Object.defineProperty(globalThis, 'navigator', {
      configurable: true,
      value: { platform: 'Win32', userAgent: 'Windows' }
    })

    vi.spyOn(globalThis, 'fetch').mockResolvedValue(new Response('', { status: 404 }))
    await mockTauriIPC((cmd, args) => {
      if (cmd === 'mcp_lookup')
        return { available: true, path: '/mock/bin/openpencil-mcp-http', searched: ['/mock/bin'] }
      if (cmd === 'plugin:path|resolve_directory') return '/mock/home'
      if (cmd === 'plugin:fs|exists') return false
      if (cmd === 'plugin:shell|spawn') {
        const onEvent = (args as { onEvent: { onmessage: (event: unknown) => void } }).onEvent
          .onmessage
        queueMicrotask(() => {
          onEvent({
            event: 'Stderr',
            payload: Array.from(
              new TextEncoder().encode('El sistema no puede encontrar el archivo especificado.')
            )
          })
          onEvent({ event: 'Terminated', payload: { code: 1, signal: null } })
        })
        return 88
      }
      return null
    })

    expect(await spawnMCPIfNeeded()).toBeNull()
    expect(getAutomationAuthToken()).rejects.toThrow('MCP server exited before startup completed')
    expect(getAutomationStartupFailure()).toMatchObject({
      code: 'exited',
      detail: expect.stringContaining('code=')
    })
  })

  test('retains unexpected spawn errors for MCP-dependent features', async () => {
    installTauriMockWindow()
    Object.assign(globalThis.window, { location: { origin: 'tauri://localhost' } })
    Object.defineProperty(globalThis, 'navigator', {
      configurable: true,
      value: { platform: 'MacIntel', userAgent: 'Macintosh' }
    })

    vi.spyOn(globalThis, 'fetch').mockResolvedValue(new Response('', { status: 404 }))
    await mockTauriIPC((cmd) => {
      if (cmd === 'mcp_lookup')
        return { available: true, path: '/mock/bin/openpencil-mcp-http', searched: ['/mock/bin'] }
      if (cmd === 'plugin:path|resolve_directory') return '/mock/home'
      if (cmd === 'plugin:fs|exists') return false
      if (cmd === 'plugin:shell|spawn') throw new Error('shell permission denied')
      return null
    })

    expect(await spawnMCPIfNeeded()).toBeNull()
    expect(getAutomationAuthToken()).rejects.toThrow('shell permission denied')
    expect(getAutomationStartupFailure()).toMatchObject({ code: 'permission-denied' })
  })

  test('retains a language-independent missing executable diagnostic', async () => {
    installTauriMockWindow()
    Object.assign(globalThis.window, { location: { origin: 'tauri://localhost' } })
    Object.defineProperty(globalThis, 'navigator', {
      configurable: true,
      value: { platform: 'MacIntel', userAgent: 'Macintosh' }
    })

    vi.spyOn(globalThis, 'fetch').mockResolvedValue(new Response('', { status: 404 }))
    await mockTauriIPC((cmd) => {
      if (cmd === 'plugin:path|resolve_directory') return '/mock/home'
      if (cmd === 'plugin:fs|exists') return false
      if (cmd === 'mcp_lookup')
        return { available: false, path: null, searched: ['/usr/local/bin', '/mock/home/.bun/bin'] }
      return null
    })

    expect(await spawnMCPIfNeeded()).toBeNull()
    expect(getAutomationAuthToken()).rejects.toThrow('MCP automation is not installed')
    expect(getAutomationStartupFailure()).toMatchObject({
      code: 'not-installed',
      // The searched directories let a report show where the app looked.
      detail: expect.stringContaining('/mock/home/.bun/bin')
    })
  })

  test('reports an older running server as outdated with the install command for this app', async () => {
    installTauriMockWindow()
    Object.assign(globalThis.window, { location: { origin: 'tauri://localhost' } })
    Object.defineProperty(globalThis, 'navigator', {
      configurable: true,
      value: { platform: 'MacIntel', userAgent: 'Macintosh' }
    })

    vi.spyOn(globalThis, 'fetch').mockImplementation(
      fetchStub(async () =>
        Response.json({
          status: 'ok',
          version: '0.15.1',
          installCommand: 'npm i -g @open-pencil/mcp@0.15.1'
        })
      )
    )
    await mockTauriIPC((cmd) => {
      if (cmd === 'plugin:path|resolve_directory') return '/mock/home'
      if (cmd === 'plugin:fs|exists') return true
      return null
    })

    expect(await spawnMCPIfNeeded()).toBeNull()
    expect(getAutomationStartupFailure()).toEqual({ code: 'outdated', detail: '0.15.1' })
    // The old server names its own version; the fix must name this app's.
    const error = await getAutomationAuthToken().catch((reason: unknown) => reason)
    expect(error).toBeInstanceOf(Error)
    expect(String(error)).toContain('npm i -g @open-pencil/mcp@0.0.0-test')
    expect(String(error)).not.toContain('@open-pencil/mcp@0.15.1')
  })

  test('reports a server of the same minor without client tokens as outdated', async () => {
    installTauriMockWindow()
    Object.assign(globalThis.window, { location: { origin: 'tauri://localhost' } })
    Object.defineProperty(globalThis, 'navigator', {
      configurable: true,
      value: { platform: 'MacIntel', userAgent: 'Macintosh' }
    })

    vi.spyOn(globalThis, 'fetch').mockImplementation(
      fetchStub(async () => Response.json({ status: 'ok', version: '0.0.0-beta.1' }))
    )
    await mockTauriIPC((cmd) => {
      if (cmd === 'plugin:path|resolve_directory') return '/mock/home'
      if (cmd === 'plugin:fs|exists') return true
      return null
    })

    // Its /mcp would refuse the client token agents get, so the user is told to update it.
    expect(await spawnMCPIfNeeded()).toBeNull()
    expect(getAutomationStartupFailure()).toEqual({ code: 'outdated', detail: '0.0.0-beta.1' })
    const error = await getAutomationAuthToken().catch((reason: unknown) => reason)
    expect(String(error)).toContain('npm i -g @open-pencil/mcp@0.0.0-test')
  })

  test('spawns MCP server with shell plugin when health check is missing', async () => {
    installTauriMockWindow()
    Object.assign(globalThis.window, { location: { origin: 'tauri://localhost' } })
    Object.defineProperty(globalThis, 'navigator', {
      configurable: true,
      value: { platform: 'MacIntel' }
    })

    let healthChecks = 0
    vi.spyOn(globalThis, 'fetch').mockImplementation(
      fetchStub(async () => {
        healthChecks += 1
        if (healthChecks === 1) return new Response('', { status: 404 })
        return new Response(
          JSON.stringify({
            status: 'ok',
            version: '0.0.0-test',
            authRequired: true,
            discoveryPath: DISCOVERY_PATH,
            clientTokens: true
          }),
          { status: 200 }
        )
      })
    )

    const spawned: { onEvent: ((event: unknown) => void) | null } = { onEvent: null }
    const calls: Array<{ cmd: string; args: unknown }> = []
    await mockTauriIPC((cmd, args) => {
      calls.push({ cmd, args })
      if (cmd === 'mcp_lookup')
        return { available: true, path: '/mock/bin/openpencil-mcp-http', searched: ['/mock/bin'] }
      if (cmd === 'plugin:shell|spawn') {
        expect(args).toMatchObject({
          program: 'openpencil-mcp-http',
          args: [],
          options: {
            env: {
              PORT: '7600',
              OPENPENCIL_MCP_AUTH_TOKEN: expect.any(String),
              OPENPENCIL_MCP_CORS_ORIGIN: 'tauri://localhost',
              OPENPENCIL_MCP_TCP: '1',
              OPENPENCIL_MCP_ROOT: '/mock/home',
              OPENPENCIL_MCP_APP_TIMEOUT_MS: '30000',
              OPENPENCIL_MCP_EXIT_ON_STDIN_CLOSE: '1'
            }
          }
        })
        spawned.onEvent = (
          args as { onEvent: { onmessage: (event: unknown) => void } }
        ).onEvent.onmessage
        return 77
      }
      const pathArg = (args as { path?: string })?.path
      if (cmd === 'plugin:fs|exists') {
        return pathArg === DISCOVERY_PATH
      }
      if (cmd === 'plugin:fs|read_text_file') {
        // Only return discovery data when reading the expected discovery path
        if (pathArg === DISCOVERY_PATH) return new TextEncoder().encode(DISCOVERY_JSON)
        return null
      }
      // Handle homeDir() IPC call from resolveTauriHomeDir
      if (cmd === 'plugin:path|resolve_directory') {
        return '/mock/home'
      }
      return null
    })

    const handle = await spawnMCPIfNeeded({ earlyExitMs: 5, healthPollMs: 5 })
    await expect(getAutomationAuthToken()).resolves.toBe('discovery-token')
    // An agent gets the client token derived from the server's, never the server's own.
    await expect(getMCPClientToken()).resolves.toBe(await mcpClientToken('discovery-token'))
    spawned.onEvent?.({ event: 'Stderr', payload: [119, 97, 114, 110] })
    handle?.disconnect()
    await Promise.resolve()

    expect(handle?.authToken).toBe('discovery-token')
    expect(calls.some((c) => c.cmd === 'plugin:shell|spawn')).toBe(true)
    // Outside an AppImage the host environment changes nothing, so the spawn leaves the
    // child's LD_LIBRARY_PATH alone.
    const spawnCall = calls.find((c) => c.cmd === 'plugin:shell|spawn')
    const spawnEnv = (spawnCall?.args as { options?: { env?: Record<string, string> } } | undefined)
      ?.options?.env
    expect(spawnEnv).not.toHaveProperty('LD_LIBRARY_PATH')
    expect(
      calls.some(
        (c) =>
          c.cmd === 'plugin:fs|read_text_file' &&
          (c.args as { path?: string })?.path === DISCOVERY_PATH
      )
    ).toBe(true)
    expect(calls.at(-1)).toEqual({ cmd: 'plugin:shell|kill', args: { cmd: 'killChild', pid: 77 } })
  })

  test('starts the MCP server with the host environment, under its own settings', async () => {
    installTauriMockWindow()
    Object.assign(globalThis.window, { location: { origin: 'tauri://localhost' } })
    Object.defineProperty(globalThis, 'navigator', {
      configurable: true,
      value: { platform: 'Linux x86_64' }
    })

    let healthChecks = 0
    vi.spyOn(globalThis, 'fetch').mockImplementation(
      fetchStub(async () => {
        healthChecks += 1
        if (healthChecks === 1) return new Response('', { status: 404 })
        return new Response(
          JSON.stringify({
            status: 'ok',
            version: '0.0.0-test',
            authRequired: true,
            discoveryPath: DISCOVERY_PATH,
            clientTokens: true
          }),
          { status: 200 }
        )
      })
    )

    const calls: Array<{ cmd: string; args: unknown }> = []
    await mockTauriIPC((cmd, args) => {
      calls.push({ cmd, args })
      if (cmd === 'mcp_lookup')
        return { available: true, path: '/mock/bin/openpencil-mcp-http', searched: ['/mock/bin'] }
      // As in the AppImage: its mount stripped from the library path, and a port in the
      // environment that the server's own setting must override.
      if (cmd === 'host_process_env') return { LD_LIBRARY_PATH: '/usr/lib:/opt/lib', PORT: '1' }
      if (cmd === 'plugin:shell|spawn') {
        expect(args).toMatchObject({
          program: 'openpencil-mcp-http',
          args: [],
          options: {
            env: {
              PORT: '7600',
              LD_LIBRARY_PATH: '/usr/lib:/opt/lib'
            }
          }
        })
        return 77
      }
      const pathArg = (args as { path?: string })?.path
      if (cmd === 'plugin:fs|exists') {
        return pathArg === DISCOVERY_PATH
      }
      if (cmd === 'plugin:fs|read_text_file') {
        if (pathArg === DISCOVERY_PATH) return new TextEncoder().encode(DISCOVERY_JSON)
        return null
      }
      if (cmd === 'plugin:path|resolve_directory') {
        return '/mock/home'
      }
      return null
    })

    const handle = await spawnMCPIfNeeded({ earlyExitMs: 5, healthPollMs: 5 })
    expect(handle?.authToken).toBe('discovery-token')
    expect(handle?.managed).toBe(true)
    expect(calls.some((c) => c.cmd === 'plugin:shell|spawn')).toBe(true)
  })

  test('keeps waiting for a server that is slow to answer while its child runs', async () => {
    installTauriMockWindow()
    Object.assign(globalThis.window, { location: { origin: 'tauri://localhost' } })
    Object.defineProperty(globalThis, 'navigator', {
      configurable: true,
      value: { platform: 'Win32', userAgent: 'Windows' }
    })

    let healthChecks = 0
    vi.spyOn(globalThis, 'fetch').mockImplementation(
      fetchStub(async () => {
        healthChecks += 1
        // Slower than the five fixed tries the app used to allow.
        if (healthChecks <= 9) return new Response('', { status: 404 })
        return new Response(
          JSON.stringify({
            status: 'ok',
            version: '0.0.0-test',
            authRequired: true,
            discoveryPath: DISCOVERY_PATH,
            clientTokens: true
          }),
          { status: 200 }
        )
      })
    )
    await mockTauriIPC((cmd, args) => {
      if (cmd === 'mcp_lookup')
        return { available: true, path: '/mock/bin/openpencil-mcp-http', searched: ['/mock/bin'] }
      if (cmd === 'plugin:shell|spawn') return 77
      const pathArg = (args as { path?: string })?.path
      if (cmd === 'plugin:fs|exists') return pathArg === DISCOVERY_PATH
      if (cmd === 'plugin:fs|read_text_file')
        return pathArg === DISCOVERY_PATH ? new TextEncoder().encode(DISCOVERY_JSON) : null
      if (cmd === 'plugin:path|resolve_directory') return '/mock/home'
      return null
    })

    const handle = await spawnMCPIfNeeded({
      earlyExitMs: 5,
      healthPollMs: 5,
      healthDeadlineMs: 5000
    })
    expect(handle?.managed).toBe(true)
    expect(healthChecks).toBeGreaterThan(9)
  })

  test('reports a child that exits while the app waits as exited, not as a timeout', async () => {
    installTauriMockWindow()
    Object.assign(globalThis.window, { location: { origin: 'tauri://localhost' } })
    Object.defineProperty(globalThis, 'navigator', {
      configurable: true,
      value: { platform: 'MacIntel', userAgent: 'Macintosh' }
    })

    vi.spyOn(globalThis, 'fetch').mockResolvedValue(new Response('', { status: 404 }))
    await mockTauriIPC((cmd, args) => {
      if (cmd === 'mcp_lookup')
        return { available: true, path: '/mock/bin/openpencil-mcp-http', searched: ['/mock/bin'] }
      if (cmd === 'plugin:path|resolve_directory') return '/mock/home'
      if (cmd === 'plugin:fs|exists') return false
      if (cmd === 'plugin:shell|spawn') {
        const onEvent = (args as { onEvent: { onmessage: (event: unknown) => void } }).onEvent
          .onmessage
        // Past the early-exit window, before the deadline.
        setTimeout(() => onEvent({ event: 'Terminated', payload: { code: 3, signal: null } }), 40)
        return 88
      }
      return null
    })

    const handle = await spawnMCPIfNeeded({
      earlyExitMs: 5,
      healthPollMs: 5,
      healthDeadlineMs: 5000
    })
    expect(handle).toBeNull()
    expect(getAutomationStartupFailure()).toMatchObject({
      code: 'exited',
      detail: expect.stringContaining('code=3')
    })
  })
})
