import { afterEach, beforeEach, describe, expect, test } from 'bun:test'
import { chmod, mkdir, readFile, realpath, rm, symlink, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'

import type { Client } from '@modelcontextprotocol/client'
import type { StdioClientTransport } from '@modelcontextprotocol/client/stdio'
import * as v from 'valibot'

import { JSX_REFERENCE } from '@open-pencil/design-jsx'
import { SceneGraph } from '@open-pencil/scene-graph'
import { expectDefined, getNodeOrThrow } from '@open-pencil/test-support/assert'

import type { PathConsentRequest } from '#mcp/consent'
import { startServer, type ServerHandle } from '#mcp/server'

import { connectMockBrowser, waitForBrowserRegistration, type MockBrowser } from '../helpers/server'
import { createStdioClient, waitUntil } from '../helpers/stdio'

const AUTH_TOKEN = 'test-stdio-token'
const NO_DOCUMENT_AUTH_TOKEN = 'test-stdio-no-document-token'
const isUnix = process.platform !== 'win32'
const SOCKET_DIR = join(tmpdir(), `openpencil-test-stdio-${process.pid}`)
const SOCKET_PATH = isUnix ? join(SOCKET_DIR, 'mcp.sock') : null

function textContent(content: unknown): string {
  const items = content as { type: string; text: string }[]
  return expectDefined(
    items.find((c) => c.type === 'text'),
    'text content'
  ).text
}

/** The JSON a tool returned as text, checked against the shape the test expects. */
function parseTextContent<T>(content: unknown, schema: v.GenericSchema<unknown, T>): T {
  return v.parse(v.pipe(v.string(), v.parseJson(), schema), textContent(content))
}

describe('MCP stdio transport', () => {
  let handle: ServerHandle | undefined
  let graph: SceneGraph | undefined
  let browser: MockBrowser | undefined
  let client: Client | undefined
  let transport: StdioClientTransport | undefined
  let stderrText: (() => string) | undefined
  const roots = [join(SOCKET_DIR, 'one'), join(SOCKET_DIR, 'two')]
  let questions: PathConsentRequest[] = []

  beforeEach(async () => {
    // Fail-safe: clean up any leftover state from a failed previous test
    if (client) await client.close().catch(() => undefined)
    if (browser) browser.close()
    if (transport) await transport.close().catch(() => undefined)
    if (handle) await handle.close().catch(() => undefined)

    graph = new SceneGraph()
    questions = []
    await Promise.all(roots.map((root) => mkdir(root, { recursive: true })))

    if (isUnix) await mkdir(SOCKET_DIR, { recursive: true })

    // Bun does not run afterEach() when beforeEach() throws, so we must clean
    // up any partially-initialized resources ourselves before rethrowing.
    try {
      handle = await startServer({
        httpPort: 0,
        withTcp: true,
        socketPath: SOCKET_PATH,
        authToken: AUTH_TOKEN,
        disabledTools: ['clone_nodes'],
        enableEval: false,
        mcpRoots: roots,
        pathConsent: async (request) => {
          questions.push(request)
          if (request.path.endsWith('denied.fig')) throw new Error('Consent denied')
        }
      })

      if (!handle.httpPort) {
        throw new Error('TCP listener not started — httpPort is undefined')
      }

      browser = await connectMockBrowser(handle.httpPort, graph, AUTH_TOKEN)
      await waitForBrowserRegistration(handle.httpPort)

      const socketPath = handle.socketPath ?? ''
      if (isUnix && !socketPath) {
        throw new Error('Unix socket listener not started — socketPath is undefined')
      }
      const ctx = await createStdioClient(socketPath, AUTH_TOKEN)
      client = ctx.client
      transport = ctx.transport
      stderrText = ctx.stderrText
    } catch (err) {
      if (client) await client.close().catch(() => undefined)
      if (browser) browser.close()
      if (transport) await transport.close().catch(() => undefined)
      if (handle) await handle.close().catch(() => undefined)
      throw err
    }
  }, 15000)

  afterEach(async () => {
    if (client) await client.close().catch(() => undefined)
    if (browser) browser.close()
    if (transport) await transport.close().catch(() => undefined)
    if (handle) await handle.close().catch(() => undefined)
    await rm(SOCKET_DIR, { recursive: true, force: true })
    handle = undefined
    browser = undefined
    client = undefined
    transport = undefined
    stderrText = undefined
  })

  function requireClient(): Client {
    if (!client) throw new Error('client not initialized')
    return client
  }
  function requireGraph(): SceneGraph {
    if (!graph) throw new Error('graph not initialized')
    return graph
  }

  test('lists tools over stdio', async () => {
    const { tools } = await requireClient().listTools()
    const names = tools.map((t) => t.name)
    expect(names).toContain('create_shape')
    expect(names).toContain('get_page_tree')
    expect(names).toContain('save_document')
    expect(names).toContain('list_documents')
    expect(names).toContain('get_codegen_prompt')
    expect(names).toContain('get_authoring_reference')
    expect(names).not.toContain('clone_nodes')
    const createShape = expectDefined(
      tools.find((tool) => tool.name === 'create_shape'),
      'create_shape tool'
    )
    expect(JSON.stringify(createShape.inputSchema)).toContain('document_id')
    expect(JSON.stringify(createShape.inputSchema)).toContain('page_id')
    expect(tools.length).toBeGreaterThan(30)
  }, 10000)

  test('stdio uses server roots, recent-file filter and server consent, not its own cwd', async () => {
    const app = expectDefined(browser, 'browser')
    const first = await realpath(roots[0])
    const second = await realpath(roots[1])
    const outside = join(SOCKET_DIR, 'sibling.fig')
    const allowed = join(second, 'allowed.fig')
    const denied = join(second, 'denied.fig')
    const call = (path: string) =>
      requireClient().callTool({ name: 'open_document', arguments: { path } })
    expect((await call('relative.fig')).isError).not.toBe(true)
    expect((await call(allowed)).isError).not.toBe(true)
    expect((await call(outside)).isError).toBe(true)
    if (isUnix) {
      const link = join(second, 'escape.fig')
      await symlink(outside, link)
      expect((await call(link)).isError).toBe(true)
    }
    expect((await call(denied)).isError).toBe(true)
    expect(questions.map((q) => q.path)).toEqual([join(first, 'relative.fig'), allowed, denied])
    expect(questions[1]).toMatchObject({
      client: 'test-stdio-client',
      tool: 'open_document',
      access: 'write'
    })
    expect(app.requests.filter((r) => r.command === 'open_document')).toHaveLength(2)
    const files = [outside, allowed].map((path) => ({
      name: 'a.fig',
      path,
      updated_at: '2026-01-01'
    }))
    app.results.set('list_recent_documents', { files })
    const recent = await requireClient().callTool({ name: 'list_recent_documents', arguments: {} })
    expect(textContent(recent.content)).toContain('allowed.fig')
    expect(textContent(recent.content)).not.toContain('sibling.fig')
  })

  test('an export asks the app with the format it wrote', async () => {
    const app = expectDefined(browser, 'browser')
    // A PNG's first bytes; the app's own export answers with the image it drew.
    app.results.set('tool', { mimeType: 'image/png', base64: 'iVBORw0KGgo=' })
    const path = join(await realpath(roots[0]), 'shots', 'home.png')
    const result = await requireClient().callTool({ name: 'export_image', arguments: { path } })
    expect(result.isError).not.toBe(true)
    expect(questions).toEqual([
      expect.objectContaining({ tool: 'export_image', path, mimeType: 'image/png' })
    ])
  })

  test('create_shape via stdio creates a node', async () => {
    const result = await requireClient().callTool({
      name: 'create_shape',
      arguments: { type: 'FRAME', x: 10, y: 20, width: 200, height: 100, name: 'StdioFrame' }
    })
    expect(result.isError).not.toBe(true)
    const data = parseTextContent(
      result.content,
      v.object({ id: v.string(), name: v.string(), type: v.string() })
    )
    expect(data.type).toBe('FRAME')
    expect(data.name).toBe('StdioFrame')

    expect(getNodeOrThrow(requireGraph(), data.id).width).toBe(200)
  }, 10000)

  test('tool target fields are sent in the app RPC envelope', async () => {
    const result = await requireClient().callTool({
      name: 'create_shape',
      arguments: {
        document_id: 'doc-1',
        page_id: 'page-1',
        agent_name: 'Reviewer',
        type: 'FRAME',
        x: 10,
        y: 20,
        width: 200,
        height: 100,
        name: 'TargetedFrame'
      }
    })
    expect(result.isError).not.toBe(true)
    const request = expectDefined(
      browser?.requests.find((item) => {
        const args = item.args as { name?: string } | undefined
        return item.command === 'tool' && args?.name === 'create_shape'
      }),
      'tool request'
    )
    const requestArgs = request.args as
      | {
          name?: string
          document_id?: string
          page_id?: string
          agent?: { name?: string }
          args?: Record<string, unknown>
        }
      | undefined
    expect(requestArgs?.document_id).toBe('doc-1')
    expect(requestArgs?.page_id).toBe('page-1')
    expect(requestArgs?.args?.document_id).toBeUndefined()
    expect(requestArgs?.args?.page_id).toBeUndefined()
    // The name the call gave its agent goes with the session, not to the tool.
    expect(requestArgs?.agent?.name).toBe('Reviewer')
    expect(requestArgs?.args?.agent_name).toBeUndefined()
  })

  test('list_documents via stdio returns open documents', async () => {
    const result = await requireClient().callTool({ name: 'list_documents', arguments: {} })
    expect(result.isError).not.toBe(true)
    const data = parseTextContent(
      result.content,
      v.object({
        documents: v.array(v.object({ id: v.string(), current_page_id: v.string() }))
      })
    )
    expect(data.documents[0].id).toBe('doc-1')
    expect(data.documents[0].current_page_id).toBe(
      expectDefined(browser, 'mock browser').graph.getPages()[0].id
    )
  })

  test('save_document via stdio succeeds', async () => {
    const result = await requireClient().callTool({ name: 'save_document', arguments: {} })
    expect(result.isError).not.toBe(true)
    const data = parseTextContent(result.content, v.object({ saved: v.boolean() }))
    expect(data.saved).toBe(true)
  }, 10000)

  test('get_codegen_prompt via stdio returns prompt', async () => {
    const result = await requireClient().callTool({ name: 'get_codegen_prompt', arguments: {} })
    expect(result.isError).not.toBe(true)
    const data = parseTextContent(result.content, v.object({ prompt: v.string() }))
    expect(data.prompt.length).toBeGreaterThan(100)
    expect(data.prompt).not.toContain(JSX_REFERENCE)
  }, 10000)

  test('get_authoring_reference via stdio returns the design JSX reference', async () => {
    const result = await requireClient().callTool({
      name: 'get_authoring_reference',
      arguments: {}
    })
    expect(result.isError).not.toBe(true)
    const data = parseTextContent(result.content, v.object({ reference: v.string() }))
    expect(data.reference).toBe(JSX_REFERENCE)
  }, 10000)

  test('sequential tool calls work (create then delete)', async () => {
    const create = await requireClient().callTool({
      name: 'create_shape',
      arguments: { type: 'RECTANGLE', x: 0, y: 0, width: 50, height: 50 }
    })
    expect(create.isError).not.toBe(true)
    const { id } = parseTextContent(create.content, v.object({ id: v.string() }))

    expect(getNodeOrThrow(requireGraph(), id)).toBeDefined()

    await requireClient().callTool({ name: 'delete_nodes', arguments: { ids: [id] } })
    expect(requireGraph().getNode(id)).toBeUndefined()
  }, 10000)

  test('gives its session back when the client leaves', async () => {
    await requireClient().listTools()
    const closed = () =>
      expectDefined(browser, 'browser').requests.some(
        (request) => request.command === 'agent_session_closed'
      )
    expect(closed()).toBe(false)
    await requireClient().close()
    await waitUntil(closed, 'the session to close')
  })

  test('passes on what the server sends outside a response', async () => {
    const changed = new Promise<void>((resolve) => {
      requireClient().setNotificationHandler('notifications/tools/list_changed', () => resolve())
    })
    await requireClient().listTools()
    // The app leaving changes which tools answer, which the server tells every session.
    expectDefined(browser, 'browser').close()
    await changed
  })

  test('a session the server gave to another client is opened again unnoticed', async () => {
    const app = expectDefined(browser, 'browser')
    const port = expectDefined(handle?.httpPort, 'port')
    await requireClient().listTools()
    const closed = () =>
      app.requests.filter((request) => request.command === 'agent_session_closed').length
    // Ten more clients fill the server, so the bridge's idle session makes room for the tenth.
    for (let i = 0; i < 10; i++) {
      const response = await fetch(`http://127.0.0.1:${port}/mcp`, {
        method: 'POST',
        headers: {
          Authorization: `Bearer ${AUTH_TOKEN}`,
          accept: 'application/json, text/event-stream',
          'content-type': 'application/json'
        },
        body: JSON.stringify({
          jsonrpc: '2.0',
          id: 1,
          method: 'initialize',
          params: {
            protocolVersion: '2025-06-18',
            capabilities: {},
            clientInfo: { name: `crowd-${i}`, version: '1' }
          }
        })
      })
      expect(response.status).toBe(200)
      await response.text()
    }
    await waitUntil(() => closed() === 1, 'the bridge session to make room')
    // The client asks as usual; the bridge opens a session again without a new initialize.
    const { tools } = await requireClient().listTools()
    expect(tools.length).toBeGreaterThan(0)
  })

  test('stderr does not contain JSON-RPC', async () => {
    await requireClient().callTool({
      name: 'create_shape',
      arguments: { type: 'FRAME', x: 0, y: 0, width: 100, height: 100 }
    })

    const allStderr = stderrText?.() ?? ''
    expect(allStderr).not.toContain('"jsonrpc"')
    expect(allStderr).not.toContain('"method"')
  }, 10000)
})

describe('MCP stdio readiness without an open document', () => {
  test('readiness marker means server reachable, while document tools report no document', async () => {
    if (isUnix) await mkdir(SOCKET_DIR, { recursive: true })
    const handle = await startServer({
      httpPort: 0,
      withTcp: true,
      socketPath: isUnix ? join(SOCKET_DIR, 'mcp-no-document.sock') : null,
      authToken: NO_DOCUMENT_AUTH_TOKEN,
      enableEval: false,
      mcpRoot: null,
      // No app ever registers; the default 10 s wait only slows the assertion.
      appWaitTimeoutMs: 50
    })

    let client: Client | undefined
    let transport: StdioClientTransport | undefined
    try {
      const socketPath = handle.socketPath ?? ''
      const ctx = await createStdioClient(socketPath, NO_DOCUMENT_AUTH_TOKEN)
      client = ctx.client
      transport = ctx.transport

      expect(ctx.stderrText()).toContain('document availability is checked per tool call')

      const result = await client.callTool({ name: 'get_current_page', arguments: {} })
      expect(result.isError).toBe(true)
      const message = textContent(result.content)
      expect(message).toContain('OpenPencil app is not connected')
      expect(message).toContain('no document is open')
    } finally {
      await client?.close().catch(() => undefined)
      await transport?.close().catch(() => undefined)
      await handle.close().catch(() => undefined)
      if (isUnix) await rm(SOCKET_DIR, { recursive: true, force: true })
    }
  }, 30000)
})

describe('MCP stdio session the server gave up', () => {
  const IDLE_MS = 150
  const dir = join(tmpdir(), `openpencil-test-stdio-idle-${process.pid}`)

  test('opens another session and answers the request', async () => {
    let handle: ServerHandle | undefined
    let browser: MockBrowser | undefined
    let stdio: Awaited<ReturnType<typeof createStdioClient>> | undefined
    try {
      if (isUnix) await mkdir(dir, { recursive: true })
      handle = await startServer({
        httpPort: 0,
        withTcp: true,
        socketPath: isUnix ? join(dir, 'mcp.sock') : null,
        authToken: AUTH_TOKEN,
        enableEval: false,
        mcpRoot: null,
        sessionIdleTimeoutMs: IDLE_MS
      })
      const app = await connectMockBrowser(
        expectDefined(handle.httpPort, 'port'),
        new SceneGraph(),
        AUTH_TOKEN
      )
      browser = app
      stdio = await createStdioClient(handle.socketPath ?? '', AUTH_TOKEN)
      const { client } = stdio
      const before = await client.listTools()
      await Bun.sleep(IDLE_MS * 4)
      const opened = () =>
        app.requests.filter((request) => request.command === 'agent_session_opened').length
      expect((await client.listTools()).tools.length).toBe(before.tools.length)
      // The server tells the app without waiting, over a socket of its own.
      await waitUntil(() => opened() === 2, 'the replacement session to open')
      // The replacement serves later requests as the first session did.
      expect((await client.listTools()).tools.length).toBe(before.tools.length)
    } finally {
      // Each is closed if it was reached, whichever step failed.
      await stdio?.client.close().catch(() => undefined)
      await stdio?.transport.close().catch(() => undefined)
      browser?.close()
      await handle?.close().catch(() => undefined)
      await rm(dir, { recursive: true, force: true })
    }
  }, 15000)
})

// A sandbox may let the bridge read the discovery file but refuse the socket it names, while the
// server's TCP port stays reachable. The first request has to go through over TCP.
describe.skipIf(!isUnix)('MCP stdio bridge when the app socket is out of reach', () => {
  const dir = join(tmpdir(), `openpencil-test-stdio-tcp-${process.pid}`)
  const isRoot = process.getuid?.() === 0

  /** A socket path that cannot be connected to, and the error a connection gets. */
  const unreachable: [string, () => Promise<string>, boolean][] = [
    ['missing (ENOENT)', async () => join(dir, 'missing.sock'), false],
    [
      'a regular file',
      async () => {
        const path = join(dir, 'plain-file.sock')
        await writeFile(path, '')
        return path
      },
      false
    ],
    [
      'in a folder the client may not enter (EACCES)',
      async () => {
        const locked = join(dir, 'locked')
        await mkdir(locked, { mode: 0o000 })
        return join(locked, 'mcp.sock')
      },
      isRoot
    ]
  ]

  test.each(unreachable)(
    'answers the first initialize over TCP when the socket is %s',
    async (_label, socketPath, skip) => {
      if (skip) return
      let handle: ServerHandle | undefined
      let browser: MockBrowser | undefined
      let stdio: Awaited<ReturnType<typeof createStdioClient>> | undefined
      const discoveryPath = expectDefined(
        process.env.OPENPENCIL_MCP_DISCOVERY_PATH,
        'discovery path from the test preload'
      )
      try {
        await mkdir(dir, { recursive: true })
        handle = await startServer({
          httpPort: 0,
          withTcp: true,
          socketPath: join(dir, 'mcp.sock'),
          authToken: AUTH_TOKEN,
          enableEval: false,
          mcpRoot: null
        })
        browser = await connectMockBrowser(
          expectDefined(handle.httpPort, 'port'),
          new SceneGraph(),
          AUTH_TOKEN
        )
        // The server's own socket works; the discovery file now names one the client cannot reach.
        const discovery = v.parse(
          v.pipe(v.string(), v.parseJson(), v.looseObject({ socketPath: v.string() })),
          await readFile(discoveryPath, 'utf-8')
        )
        await writeFile(
          discoveryPath,
          JSON.stringify({ ...discovery, socketPath: await socketPath() })
        )
        // No socket or token from the environment: both come from the discovery file, as in the app.
        stdio = await createStdioClient('', null)
        const { tools } = await stdio.client.listTools()
        expect(tools.length).toBeGreaterThan(0)
      } finally {
        await stdio?.client.close().catch(() => undefined)
        await stdio?.transport.close().catch(() => undefined)
        browser?.close()
        await handle?.close().catch(() => undefined)
        await chmod(join(dir, 'locked'), 0o700).catch(() => undefined)
        await rm(dir, { recursive: true, force: true })
        await rm(discoveryPath, { force: true })
      }
    },
    20000
  )
})
