/* eslint-disable max-lines -- MCP server scenarios share lifecycle and transport fixtures */

import { describe, expect, test, beforeEach, afterEach } from 'bun:test'
import { mkdir, readFile, stat, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'

import { Client, StreamableHTTPClientTransport } from '@modelcontextprotocol/client'
import * as v from 'valibot'

import {
  MCP_AGENT_HEADER,
  MCP_DEFERS_TOOLS_HEADER,
  MCP_CHAT_HEADER
} from '@open-pencil/core/constants'
import { SceneGraph } from '@open-pencil/scene-graph'
import { MAX_LAYOUT_SPACING } from '@open-pencil/scene-graph/layout'
import { expectDefined } from '@open-pencil/test-support/assert'

import { startServer, type ServerHandle } from '#mcp/server'
import { createToolDescriptors, getMCPToolDefinitions } from '#mcp/tool/manifest'
import type { MCPToolScope } from '#mcp/tool/scope'
import { parseDiscoveryInfo } from '#mcp/transport/discovery'

import {
  connectMockBrowser,
  openWs,
  readHealth,
  readNextResponse,
  waitForBrowserRegistration,
  type MockBrowser
} from '../helpers/server'

const isUnix = process.platform !== 'win32'
const SOCKET_DIR = join(tmpdir(), `openpencil-test-server-${process.pid}`)
const TEST_MCP_ROOT = join(tmpdir(), 'open-pencil-mcp-root')
const TEST_AUTH_TOKEN = 'test-auth-token'
const TEST_CLIENT_AUTH_TOKEN = 'test-client-token'
let testCounter = 0

// ---------------------------------------------------------------------------
// Test client: starts server with ephemeral TCP port, connects mock browser + MCP client
// ---------------------------------------------------------------------------

function testSocketPath(): string | null {
  if (!isUnix) return null
  return join(SOCKET_DIR, `mcp-test-${process.pid}-${++testCounter}.sock`)
}

async function createTestClient(disabledTools: string[] = [], scope: MCPToolScope = 'document') {
  if (isUnix) await mkdir(SOCKET_DIR, { recursive: true })
  const authToken = TEST_CLIENT_AUTH_TOKEN
  const handle = await startServer({
    httpPort: 0,
    withTcp: true,
    socketPath: testSocketPath(),
    authToken,
    disabledTools,
    scope,
    enableEval: false,
    mcpRoot: null
  })

  const httpPort = handle.httpPort
  if (!httpPort) {
    await handle.close()
    throw new Error('TCP listener not started')
  }

  const graph = new SceneGraph()
  let browser: MockBrowser | undefined
  let client: Client | undefined

  try {
    browser = await connectMockBrowser(httpPort, graph, authToken)
    await waitForBrowserRegistration(httpPort)

    client = new Client({ name: 'test-client', version: '0.0.0' })
    const transport = new StreamableHTTPClientTransport(
      new URL(`http://127.0.0.1:${httpPort}/mcp`),
      {
        requestInit: { headers: { Authorization: `Bearer ${authToken}` } }
      }
    )
    await client.connect(transport)
  } catch (e) {
    await client?.close().catch(() => undefined)
    browser?.close()
    await handle.close()
    throw e
  }

  const safeClient = client
  const safeBrowser = browser
  return {
    client: safeClient,
    browser: safeBrowser,
    graph,
    handle,
    close: async () => {
      const errors: unknown[] = []
      try {
        await safeClient?.close()
      } catch (e) {
        errors.push(e)
      }
      try {
        safeBrowser?.close()
      } catch (e) {
        errors.push(e)
      }
      try {
        await handle.close()
      } catch (e) {
        errors.push(e)
      }
      if (errors.length > 0) throw errors[0]
    }
  }
}

function parseResult(result: { content: { type: string; text?: string }[] }): unknown {
  const textContent = result.content.find((c) => c.type === 'text')
  return textContent?.text ? JSON.parse(textContent.text) : null
}

// ---------------------------------------------------------------------------
// MCP tool + session tests
// ---------------------------------------------------------------------------

test('MCP exposure exclusions apply to both descriptors and registered tools', async () => {
  const def = getMCPToolDefinitions().find((tool) => tool.name === 'get_page_tree')
  if (!def) throw new Error('Missing tool fixture')
  const previous = def.exposure
  let context: Awaited<ReturnType<typeof createTestClient>> | undefined
  try {
    def.exposure = { ...previous, mcp: false }
    expect(createToolDescriptors(false).some((tool) => tool.name === def.name)).toBe(false)
    context = await createTestClient()
    const { tools } = await context.client.listTools()
    expect(tools.some((tool) => tool.name === def.name)).toBe(false)
  } finally {
    def.exposure = previous
    await context?.close()
  }
})

describe('startServer option validation', () => {
  test('rejects an app wait timeout that is not a safe non-negative integer', async () => {
    await expect(startServer({ appWaitTimeoutMs: -1 })).rejects.toThrow(RangeError)
    await expect(startServer({ appWaitTimeoutMs: 1.5 })).rejects.toThrow(
      'appWaitTimeoutMs must be a safe integer'
    )
  })

  test('rejects an invalid session idle timeout', async () => {
    for (const sessionIdleTimeoutMs of [-1, Number.NaN, Infinity, 1.5, 2_147_483_648]) {
      await expect(startServer({ sessionIdleTimeoutMs })).rejects.toThrow(RangeError)
    }
  })
})

describe('MCP server', () => {
  let client: Client
  let graph: SceneGraph
  let cleanup: (() => Promise<void>) | null = null

  beforeEach(async () => {
    try {
      const ctx = await createTestClient()
      client = ctx.client
      graph = ctx.graph
      cleanup = ctx.close
    } catch (e) {
      if (cleanup) await cleanup().catch(() => undefined)
      throw e
    }
  })

  afterEach(async () => {
    if (cleanup) await cleanup()
    cleanup = null
  })

  test('lists all registered tools', async () => {
    const { tools } = await client.listTools()
    // The app has a design open, so tools for other kinds of document are not listed.
    const expectedNames = createToolDescriptors(false)
      .filter((tool) => tool.availability === 'default' && !tool.documentKinds)
      .map((tool) => tool.name)
      .sort()
    expect(tools.map((tool) => tool.name).sort()).toEqual(expectedNames)
  })

  test('describes tool inputs without what tells a client nothing', async () => {
    const { tools } = await client.listTools()
    const schemas = JSON.stringify(tools.map((tool) => tool.inputSchema))
    expect(schemas).not.toContain('$schema')
    expect(schemas).not.toContain('"additionalProperties":false')
    expect(schemas).not.toContain('"required":[]')
    expect(tools.find((tool) => tool.name === 'get_node')?.inputSchema.properties).toHaveProperty(
      'document_id'
    )
    const layout = tools.find((tool) => tool.name === 'set_layout')
    expect(layout?.inputSchema.properties?.spacing).toEqual({
      type: 'number',
      description: expect.any(String),
      minimum: 0,
      maximum: MAX_LAYOUT_SPACING
    })
  })

  test('still takes a number written as a string', async () => {
    const created = await client.callTool({
      name: 'create_shape',
      arguments: { type: 'RECTANGLE', x: 0, y: 0, width: '40', height: 20 }
    })
    expect(created.isError).toBeFalsy()
    const rectangle = [...graph.getAllNodes()].find((node) => node.type === 'RECTANGLE')
    expect(rectangle?.width).toBe(40)
  })

  test('describes effects, capabilities, and runtime availability independently', () => {
    const descriptors = createToolDescriptors(true)
    const byName = new Map(descriptors.map((tool) => [tool.name, tool] as const))
    expect(byName.get('get_page_tree')?.effect).toBe('read')
    expect(byName.get('switch_page')?.effect).toBe('read')
    expect(byName.get('set_viewport')?.effect).toBe('read')
    expect(byName.get('export_image')?.effect).toBe('read')
    expect(byName.get('save_document')?.effect).toBe('write')
    expect(byName.get('open_document')?.effect).toBe('read')
    expect(byName.get('open_document')?.capabilities).toEqual(['filesystem:read', 'document:read'])
    expect(byName.get('list_recent_documents')?.capabilities).toEqual(['filesystem:read'])
    expect(byName.get('close_document')?.effect).toBe('write')
    expect(byName.get('update_node')?.effect).toBe('write')
    expect(byName.get('create_document')?.capabilities).toEqual([
      'document:write',
      'filesystem:write'
    ])
    expect(byName.get('activate_document')?.effect).toBe('read')
    expect(byName.get('undo')?.capabilities).toEqual(['document:write'])
    expect(byName.get('redo')?.effect).toBe('write')
    expect(byName.get('get_settings')?.capabilities).toEqual(['settings:read'])
    expect(byName.get('update_settings')?.capabilities).toEqual(['settings:write'])
    expect(byName.get('eval')?.availability).toBe('eval')
    expect(byName.get('eval')?.capabilities).toContain('code:execute')
  })

  test('omits tools disabled in the generic registration filter', async () => {
    if (cleanup) await cleanup()
    cleanup = null

    const ctx = await createTestClient(['create_shape', 'list_documents'])
    client = ctx.client
    graph = ctx.graph
    cleanup = ctx.close

    const { tools } = await client.listTools()
    const names = tools.map((tool) => tool.name)
    expect(names).not.toContain('create_shape')
    expect(names).not.toContain('list_documents')
    expect(names).toContain('get_page_tree')

    const healthResponse = await fetch(`http://127.0.0.1:${ctx.handle.httpPort}/health`, {
      headers: { Authorization: `Bearer ${TEST_CLIENT_AUTH_TOKEN}` }
    })
    const health = await readHealth(healthResponse)
    const descriptors = health.tools ?? []
    expect(descriptors.find((tool) => tool.name === 'create_shape')?.enabled).toBe(false)
    expect(descriptors.find((tool) => tool.name === 'list_documents')?.enabled).toBe(false)
    expect(descriptors.find((tool) => tool.name === 'get_page_tree')?.enabled).toBe(true)
  })

  test('tools expose standard MCP effect annotations', async () => {
    const { tools } = await client.listTools()
    const byName = new Map(tools.map((tool) => [tool.name, tool] as const))
    expect(byName.get('get_page_tree')?.annotations?.readOnlyHint).toBe(true)
    expect(byName.get('get_page_tree')?.annotations?.destructiveHint).toBe(false)
    expect(byName.get('update_node')?.annotations?.readOnlyHint).toBe(false)
    expect(byName.get('update_node')?.annotations?.destructiveHint).toBe(true)
  })

  test('tools have descriptions and input schemas', async () => {
    const { tools } = await client.listTools()
    for (const tool of tools) {
      expect(tool.description).toBeTruthy()
      expect(tool.inputSchema).toBeDefined()
    }
  })

  test('moves a grouped page to the root without treating it as the RPC target', async () => {
    const page = graph.getPages()[0]
    const folder = await client.callTool({
      name: 'create_page_folder',
      arguments: { name: 'Drafts', page_ids: [page.id] }
    })
    const { folder_id } = v.parse(v.object({ folder_id: v.string() }), parseResult(folder))
    const moved = await client.callTool({
      name: 'move_page_item',
      arguments: { item_id: page.id, parent_id: null, index: 0 }
    })
    expect(moved.isError).not.toBe(true)
    const tree = await client.callTool({ name: 'list_page_tree', arguments: {} })
    expect(parseResult(tree)).toMatchObject({
      items: [
        { page_id: page.id, parent_id: null, index: 0 },
        { folder_id, parent_id: null, index: 1 }
      ]
    })
  })

  test('create_shape creates a node on the live canvas', async () => {
    const result = await client.callTool({
      name: 'create_shape',
      arguments: { type: 'FRAME', x: 0, y: 0, width: 200, height: 100, name: 'Test' }
    })
    expect(result.isError).not.toBe(true)
    const data = parseResult(result) as { id: string; name: string; type: string }
    expect(data.type).toBe('FRAME')
    expect(data.name).toBe('Test')

    const node = graph.getNode(data.id)
    expect(node).toBeDefined()
    expect(node?.name).toBe('Test')
  })

  test('set_fill validates and applies color', async () => {
    const create = await client.callTool({
      name: 'create_shape',
      arguments: { type: 'RECTANGLE', x: 0, y: 0, width: 50, height: 50 }
    })
    const { id } = parseResult(create) as { id: string }

    const fill = await client.callTool({
      name: 'set_fill',
      arguments: { id, color: '#00ff00' }
    })
    expect(fill.isError).not.toBe(true)
  })

  test('rejects arguments a tool does not take instead of dropping them', async () => {
    const create = await client.callTool({
      name: 'create_shape',
      arguments: { type: 'RECTANGLE', x: 0, y: 0, width: 50, height: 50 }
    })
    const { id } = parseResult(create) as { id: string }

    const update = await client.callTool({
      name: 'update_node',
      arguments: { id, properties: { x: 0, y: 500 } }
    })
    expect(update.isError).toBe(true)
    expect(graph.getNode(id)?.y).toBe(0)
  })

  test('get_page_tree returns page structure', async () => {
    await client.callTool({
      name: 'create_shape',
      arguments: { type: 'FRAME', x: 0, y: 0, width: 100, height: 100, name: 'F1' }
    })
    const result = await client.callTool({ name: 'get_page_tree', arguments: {} })
    expect(result.isError).not.toBe(true)
    const data = parseResult(result) as { children: { name: string }[] }
    expect(data.children.some((c) => c.name === 'F1')).toBe(true)
  })

  test('delete_nodes removes a node', async () => {
    const create = await client.callTool({
      name: 'create_shape',
      arguments: { type: 'RECTANGLE', x: 0, y: 0, width: 50, height: 50 }
    })
    const { id } = parseResult(create) as { id: string }

    await client.callTool({ name: 'delete_nodes', arguments: { ids: [id] } })

    const get = await client.callTool({ name: 'get_node', arguments: { id } })
    const data = parseResult(get) as { error?: string }
    expect(data.error).toContain('not found')
  })

  test('find_nodes filters by type', async () => {
    await client.callTool({
      name: 'create_shape',
      arguments: { type: 'FRAME', x: 0, y: 0, width: 100, height: 100 }
    })
    await client.callTool({
      name: 'create_shape',
      arguments: { type: 'RECTANGLE', x: 0, y: 0, width: 50, height: 50 }
    })
    await client.callTool({
      name: 'create_shape',
      arguments: { type: 'FRAME', x: 0, y: 0, width: 100, height: 100 }
    })
    const result = await client.callTool({ name: 'find_nodes', arguments: { type: 'FRAME' } })
    const data = parseResult(result) as { count: number }
    expect(data.count).toBe(2)
  })

  test('get_codegen_prompt returns prompt text', async () => {
    const result = await client.callTool({ name: 'get_codegen_prompt', arguments: {} })
    expect(result.isError).not.toBe(true)
    const data = parseResult(result) as { prompt: string }
    expect(data.prompt.length).toBeGreaterThan(100)
  })
})

// ---------------------------------------------------------------------------
// mcpRoot tests
// ---------------------------------------------------------------------------

describe('MCP server sharing only the selection', () => {
  let ctx: Awaited<ReturnType<typeof createTestClient>> | null = null

  beforeEach(async () => {
    ctx = await createTestClient([], 'selection')
  })

  afterEach(async () => {
    await ctx?.close()
    ctx = null
  })

  test('lists only the selection read tools', async () => {
    const { tools } = await expectDefined(ctx, 'client').client.listTools()
    expect(tools.map((tool) => tool.name).sort()).toEqual([
      'describe',
      'export_image',
      'get_node',
      'get_page_tree',
      'get_selection'
    ])
  })

  test('marks every tool call with the scope for the app to enforce', async () => {
    const { client, browser } = expectDefined(ctx, 'client')
    await client.callTool({ name: 'get_selection', arguments: {} })
    const call = browser.requests.find((request) => request.command === 'tool')
    expect(call?.args).toMatchObject({ name: 'get_selection', scope: 'selection' })
  })

  test('refuses to write an export to a file', async () => {
    const { client, browser } = expectDefined(ctx, 'client')
    const result = await client.callTool({
      name: 'export_image',
      arguments: { path: 'selection.png' }
    })
    expect(result.isError).toBe(true)
    expect(browser.requests.map((request) => request.command)).not.toContain('tool')
  })

  test('keeps raw RPC to the selection tools, so it cannot reach settings', async () => {
    const { browser, handle } = expectDefined(ctx, 'client')
    const rpc = (body: object) =>
      fetch(`http://127.0.0.1:${handle.httpPort}/rpc`, {
        method: 'POST',
        headers: {
          Authorization: `Bearer ${TEST_CLIENT_AUTH_TOKEN}`,
          'Content-Type': 'application/json'
        },
        body: JSON.stringify(body)
      }).then((response) => response.json() as Promise<unknown>)

    expect(await rpc({ command: 'update_settings', args: { mcp: {} } })).toMatchObject({
      ok: false
    })
    expect(
      await rpc({ command: 'tool', args: { name: 'delete_nodes', args: { ids: ['0:1'] } } })
    ).toMatchObject({ ok: false })
    expect(browser.requests.map((request) => request.command)).not.toContain('update_settings')

    await rpc({ command: 'tool', args: { name: 'get_node', args: { id: '0:1' } } })
    const call = browser.requests.find((request) => request.command === 'tool')
    expect(call?.args).toMatchObject({ name: 'get_node', scope: 'selection' })
  })

  test('keeps requests sent over an authenticated socket to the selection tools too', async () => {
    const { browser, handle } = expectDefined(ctx, 'client')
    const socket = await openWs(`ws://127.0.0.1:${handle.httpPort}`, TEST_CLIENT_AUTH_TOKEN)
    const response = v.looseObject({ type: v.literal('response'), id: v.string(), ok: v.boolean() })
    const request = async (id: string, command: string, args: object) => {
      socket.send(JSON.stringify({ type: 'request', id, command, args }))
      return readNextResponse(socket, response)
    }

    try {
      expect(await request('settings', 'update_settings', { settings: {} })).toMatchObject({
        id: 'settings',
        ok: false
      })
      expect(await request('eval', 'eval', { code: 'figma.currentPage.name' })).toMatchObject({
        ok: false
      })
      expect(
        await request('delete', 'tool', { name: 'delete_nodes', args: { ids: ['0:1'] } })
      ).toMatchObject({ ok: false })
      expect(browser.requests.map((item) => item.command)).toEqual(['agent_session_opened'])

      // What the selection allows goes through, marked with the scope whatever the caller wrote.
      await request('read', 'tool', { name: 'get_node', args: { id: '0:1' }, scope: 'document' })
      expect(browser.requests).toHaveLength(2)
      expect(browser.requests[1]).toMatchObject({
        command: 'tool',
        args: { name: 'get_node', scope: 'selection' }
      })
    } finally {
      socket.close()
    }
  })
})

describe('raw RPC', () => {
  test('forwards render JSX to the app as written, with its placement', async () => {
    const ctx = await createTestClient()
    try {
      const { browser, handle } = ctx
      const args = {
        jsx: "<Frame w={100} h={100} fill={designVar('Brand/primary')} />",
        replace_id: '0:1',
        insert_index: 0
      }
      await fetch(`http://127.0.0.1:${handle.httpPort}/rpc`, {
        method: 'POST',
        headers: {
          Authorization: `Bearer ${TEST_CLIENT_AUTH_TOKEN}`,
          'Content-Type': 'application/json'
        },
        body: JSON.stringify({ command: 'tool', args: { name: 'render', args } })
      })
      // The app renders it, so variable references survive; a tree sent as JSON would lose them.
      const call = expectDefined(browser, 'browser').requests.find(
        (request) => request.command === 'tool'
      )
      expect(call?.args).toEqual({ name: 'render', args })
    } finally {
      await ctx.close()
    }
  })
})

describe('MCP server with mcpRoot', () => {
  async function withMCPRootServer(
    mcpRoot: string | null,
    fn: (client: Client, browser: MockBrowser, graph: SceneGraph, httpPort: number) => Promise<void>
  ) {
    if (isUnix) await mkdir(SOCKET_DIR, { recursive: true })
    if (mcpRoot) await mkdir(mcpRoot, { recursive: true })
    const handle = await startServer({
      httpPort: 0,
      withTcp: true,
      socketPath: testSocketPath(),
      authToken: TEST_AUTH_TOKEN,
      enableEval: false,
      mcpRoot
    })

    let browser: MockBrowser | null = null
    let client: Client | null = null

    try {
      const httpPort = handle.httpPort
      if (!httpPort) throw new Error('withTcp: true did not produce an HTTP port')

      const graph = new SceneGraph()
      browser = await connectMockBrowser(httpPort, graph, TEST_AUTH_TOKEN)
      await waitForBrowserRegistration(httpPort)

      client = new Client({ name: 'test-root', version: '0.0.0' })
      const transport = new StreamableHTTPClientTransport(
        new URL(`http://127.0.0.1:${httpPort}/mcp`),
        { requestInit: { headers: { Authorization: `Bearer ${TEST_AUTH_TOKEN}` } } }
      )
      await client.connect(transport)

      await fn(client, browser, graph, httpPort)
    } finally {
      await client?.close().catch(() => undefined)
      browser?.close()
      await handle.close()
    }
  }

  test('a browser app reads and writes files inside mcpRoot through /files', async () => {
    await withMCPRootServer(TEST_MCP_ROOT, async (_client, _browser, _graph, httpPort) => {
      const path = join(TEST_MCP_ROOT, 'browser', 'saved.fig')
      const url = (filePath: string) =>
        `http://127.0.0.1:${httpPort}/files/${filePath.split(/[\\/]/).map(encodeURIComponent).join('/')}`
      const auth = { authorization: `Bearer ${TEST_AUTH_TOKEN}` }
      const bytes = new Uint8Array([80, 75, 3, 4, 1, 2, 3])

      const put = await fetch(url(path), { method: 'PUT', headers: auth, body: bytes })
      expect(put.status).toBe(200)
      expect(new Uint8Array(await readFile(path))).toEqual(bytes)
      const get = await fetch(url(path), { headers: auth })
      expect(new Uint8Array(await get.arrayBuffer())).toEqual(bytes)

      // Larger than one read chunk, so the file is read back across several.
      const large = Uint8Array.from({ length: 2.5 * 1024 * 1024 }, (_, i) => i % 251)
      await fetch(url(path), { method: 'PUT', headers: auth, body: large })
      const back = await fetch(url(path), { headers: auth })
      expect(new Uint8Array(await back.arrayBuffer())).toEqual(large)

      // A name the URL must carry exactly: a space, a fragment mark, a literal escape, Cyrillic.
      const awkward = join(TEST_MCP_ROOT, 'browser', 'my #1 %20 файл.fig')
      expect(
        (await fetch(url(awkward), { method: 'PUT', headers: auth, body: bytes })).status
      ).toBe(200)
      expect(new Uint8Array(await readFile(awkward))).toEqual(bytes)

      expect((await fetch(url(path))).status).toBe(401)
      const outside = join(TEST_MCP_ROOT, '..', 'outside.fig')
      expect(
        (await fetch(url(outside), { method: 'PUT', headers: auth, body: bytes })).status
      ).toBe(400)
    })
  })

  test('has no /files without mcpRoot', async () => {
    await withMCPRootServer(null, async (_client, _browser, _graph, httpPort) => {
      const response = await fetch(`http://127.0.0.1:${httpPort}/files/tmp/a.fig`, {
        headers: { authorization: `Bearer ${TEST_AUTH_TOKEN}` }
      })
      expect(response.status).toBe(404)
    })
  })

  test('registers open_document and create_document tools when mcpRoot is set', async () => {
    await withMCPRootServer(TEST_MCP_ROOT, async (client) => {
      const { tools } = await client.listTools()
      const byName = new Map(tools.map((tool) => [tool.name, tool] as const))
      expect(byName.has('open_document')).toBe(true)
      expect(byName.get('open_document')?.annotations?.readOnlyHint).toBe(true)
      expect(byName.has('create_document')).toBe(true)
    })
  })

  test('list_recent_documents keeps only recent files inside mcpRoot', async () => {
    await withMCPRootServer(TEST_MCP_ROOT, async (client, browser) => {
      const inside = join(TEST_MCP_ROOT, 'recent.fig')
      const outside = join(TEST_MCP_ROOT, '..', 'outside.fig')
      const updatedAt = '2026-01-01T00:00:00.000Z'
      browser.results.set('list_recent_documents', {
        files: [
          { path: inside, name: 'recent.fig', updated_at: updatedAt },
          { path: outside, name: 'outside.fig', updated_at: updatedAt }
        ]
      })

      const result = await client.callTool({ name: 'list_recent_documents', arguments: {} })
      expect(result.isError).not.toBe(true)
      expect(parseResult(result)).toEqual({
        files: [{ path: inside, name: 'recent.fig', updated_at: updatedAt }]
      })
    })
  })

  test('registers close_document as destructive and forwards its unsaved choice and target', async () => {
    await withMCPRootServer(TEST_MCP_ROOT, async (client, browser) => {
      const { tools } = await client.listTools()
      const closeFile = tools.find((tool) => tool.name === 'close_document')
      expect(closeFile?.annotations?.destructiveHint).toBe(true)

      const result = await client.callTool({
        name: 'close_document',
        arguments: { document_id: 'doc-1', unsaved: 'discard' }
      })
      expect(result.isError).not.toBe(true)
      expect(
        browser.requests.find((item) => item.command === 'close_document')?.args
      ).toMatchObject({
        document_id: 'doc-1',
        unsaved: 'discard'
      })
    })
  })

  test('close_document keeps a save path inside mcpRoot', async () => {
    await withMCPRootServer(TEST_MCP_ROOT, async (client, browser) => {
      const outside = await client.callTool({
        name: 'close_document',
        arguments: { unsaved: 'save', path: '/etc/escape.fig' }
      })
      expect(outside.isError).toBe(true)
      expect(browser.requests.some((item) => item.command === 'close_document')).toBe(false)
    })
  })

  test('forwards document activation and history steps with their target', async () => {
    await withMCPRootServer(TEST_MCP_ROOT, async (client, browser) => {
      const activated = await client.callTool({
        name: 'activate_document',
        arguments: { document_id: 'doc-2', page_id: '0:5' }
      })
      expect(activated.isError).not.toBe(true)
      expect(
        browser.requests.find((item) => item.command === 'activate_document')?.args
      ).toMatchObject({ document_id: 'doc-2', page_id: '0:5' })

      const undone = await client.callTool({ name: 'undo', arguments: { document_id: 'doc-2' } })
      expect(undone.isError).not.toBe(true)
      expect(JSON.stringify(undone.content)).toContain('Agent: mock')
      expect(browser.requests.find((item) => item.command === 'undo')?.args).toMatchObject({
        document_id: 'doc-2'
      })
    })
  })

  test('open, create, and activate name the session, so its later calls stay on that document', async () => {
    await withMCPRootServer(TEST_MCP_ROOT, async (client, browser) => {
      const path = join(TEST_MCP_ROOT, 'session.fig')
      await writeFile(path, '')
      await client.callTool({ name: 'open_document', arguments: { path } })
      await client.callTool({ name: 'create_document', arguments: {} })
      await client.callTool({ name: 'activate_document', arguments: { document_id: 'doc-2' } })
      const commands = new Set(['open_document', 'create_document', 'activate_document'])
      const sessions = browser.requests
        .filter((item) => commands.has(item.command))
        .map((item) => (item.args as { agent?: { session?: unknown } }).agent?.session)
      expect(sessions).toHaveLength(3)
      expect(new Set(sessions).size).toBe(1)
      expect(typeof sessions[0]).toBe('string')
    })
  })

  test('forwards settings updates and returns the resulting settings', async () => {
    await withMCPRootServer(TEST_MCP_ROOT, async (client, browser) => {
      const settings = { appearance: { theme: 'light' } }
      const result = await client.callTool({ name: 'update_settings', arguments: { settings } })
      expect(result.isError).not.toBe(true)
      expect(browser.requests.find((item) => item.command === 'update_settings')?.args).toEqual({
        settings
      })
      expect(JSON.stringify(result.content)).toContain('light')
    })
  })

  test('save_document accepts an explicit path inside mcpRoot', async () => {
    await withMCPRootServer(TEST_MCP_ROOT, async (client, browser) => {
      await mkdir(join(TEST_MCP_ROOT, 'unicode'), { recursive: true })
      const savePath = join(TEST_MCP_ROOT, 'unicode', 'пример.fig')
      const result = await client.callTool({
        name: 'save_document',
        arguments: { path: savePath }
      })

      expect(result.isError).not.toBe(true)
      const request = browser.requests.find((item) => item.command === 'save_document')
      // The server sends the canonical (realpath-resolved) path to the browser
      // to prevent TOCTOU races. On macOS, /var -> /private/var.
      const { realpath } = await import('node:fs/promises')
      const { dirname, basename } = await import('node:path')
      const canonicalPath = join(await realpath(dirname(savePath)), basename(savePath))
      expect(request?.args).toMatchObject({ path: canonicalPath })
    })
  })

  test('save_document rejects paths outside mcpRoot', async () => {
    await withMCPRootServer(TEST_MCP_ROOT, async (client, browser) => {
      const result = await client.callTool({
        name: 'save_document',
        arguments: { path: join(join(TEST_MCP_ROOT, '..'), 'outside.fig') }
      })

      expect(result.isError).toBe(true)
      expect(browser.requests.some((item) => item.command === 'save_document')).toBe(false)
    })
  })

  test('does not register open_document when mcpRoot is null', async () => {
    await withMCPRootServer(null, async (client) => {
      const { tools } = await client.listTools()
      const names = tools.map((t) => t.name)
      expect(names).not.toContain('open_document')
      expect(names).not.toContain('list_recent_documents')
      expect(names).not.toContain('create_document')
    })
  })
})

// ---------------------------------------------------------------------------
// GAP-01: server.close() resource cleanup
// ---------------------------------------------------------------------------

describe('MCP server lifecycle', () => {
  test('close() removes the discovery file from disk', async () => {
    if (isUnix) await mkdir(SOCKET_DIR, { recursive: true })
    const { getDiscoveryPath } = await import('#mcp/transport/paths')
    const discoveryPath = await getDiscoveryPath()

    const handle = await startServer({
      httpPort: 0,
      withTcp: true,
      socketPath: testSocketPath(),
      authToken: TEST_AUTH_TOKEN,
      enableEval: false,
      mcpRoot: null
    })
    try {
      expect(await Bun.file(discoveryPath).exists()).toBe(true)
    } finally {
      await handle.close()
    }
    expect(await Bun.file(discoveryPath).exists()).toBe(false)
  })

  test('close() removes the unix socket file from disk', async () => {
    if (!isUnix) return
    await mkdir(SOCKET_DIR, { recursive: true })
    const socketPath = expectDefined(testSocketPath(), 'socket path')
    expect(socketPath).toBeTruthy()

    const handle = await startServer({
      httpPort: 0,
      withTcp: true,
      socketPath,
      authToken: TEST_AUTH_TOKEN,
      enableEval: false,
      mcpRoot: null
    })
    try {
      const info = await stat(socketPath)
      expect(info.isSocket()).toBe(true)
    } finally {
      await handle.close()
    }
    await expect(stat(socketPath)).rejects.toThrow()
  })

  test('close() removes socket file when no replacement server is listening', async () => {
    if (!isUnix) return
    await mkdir(SOCKET_DIR, { recursive: true })
    const socketPath = expectDefined(testSocketPath(), 'socket path')

    const handle1 = await startServer({
      httpPort: 0,
      withTcp: false,
      socketPath,
      authToken: TEST_AUTH_TOKEN,
      enableEval: false,
      mcpRoot: null
    })
    try {
      expect(handle1.socketPath).toBe(socketPath)
    } finally {
      await handle1.close()
    }
    await expect(stat(socketPath)).rejects.toThrow()
  })

  test('close() is idempotent and does not throw on second call', async () => {
    if (isUnix) await mkdir(SOCKET_DIR, { recursive: true })
    const handle = await startServer({
      httpPort: 0,
      withTcp: true,
      socketPath: testSocketPath(),
      authToken: TEST_AUTH_TOKEN,
      enableEval: false,
      mcpRoot: null
    })
    await handle.close()
    await expect(handle.close()).resolves.toBeUndefined()
  })

  test('close() rejects subsequent RPC requests', async () => {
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
      const healthyResp = await fetch(`http://127.0.0.1:${httpPort}/health`)
      expect(healthyResp.status).toBe(200)
    } finally {
      await handle.close()
    }

    await expect(fetch(`http://127.0.0.1:${httpPort}/health`)).rejects.toThrow()
  })
})

// ---------------------------------------------------------------------------
// GAP-02: concurrent startServer calls produce non-overlapping servers
// ---------------------------------------------------------------------------

describe('MCP server concurrent startServer', () => {
  test('two simultaneous startServer calls each get their own discovery file and both stay up', async () => {
    if (isUnix) await mkdir(SOCKET_DIR, { recursive: true })
    const { getDiscoveryPath } = await import('#mcp/transport/paths')

    // Use unique socket paths so the two servers don't fight over the
    // socket file. The test still covers discovery atomicity by writing
    // to the same shared discovery path.
    const results = await Promise.allSettled([
      startServer({
        httpPort: 0,
        withTcp: true,
        socketPath: testSocketPath(),
        authToken: 'token-a',
        enableEval: false,
        mcpRoot: null
      }),
      startServer({
        httpPort: 0,
        withTcp: true,
        socketPath: testSocketPath(),
        authToken: 'token-b',
        enableEval: false,
        mcpRoot: null
      })
    ])

    const a = results[0].status === 'fulfilled' ? results[0].value : null
    const b = results[1].status === 'fulfilled' ? results[1].value : null

    if (!a || !b) {
      if (a) await a.close()
      if (b) await b.close()
      throw new Error('Multi-server startup failed')
    }

    try {
      // Both servers are listening on their own ephemeral ports.
      expect(a.httpPort).toBeGreaterThan(0)
      expect(b.httpPort).toBeGreaterThan(0)
      expect(a.httpPort).not.toBe(b.httpPort)

      // Each responds on /health with the expected auth state.
      const aHealth = await readHealth(await fetch(`http://127.0.0.1:${a.httpPort}/health`))
      const bHealth = await readHealth(await fetch(`http://127.0.0.1:${b.httpPort}/health`))
      expect(aHealth.status).toBe('no_app')
      expect(bHealth.status).toBe('no_app')

      // Discovery file exists and was last written by one of the two servers
      // (atomic rename guarantees it's a complete file, not interleaved).
      const discoveryPath = await getDiscoveryPath()
      const file = Bun.file(discoveryPath)
      expect(await file.exists()).toBe(true)
      const info = expectDefined(parseDiscoveryInfo(await file.text()), 'discovery file')
      expect(info.pid).toBe(process.pid)
      expect(['token-a', 'token-b']).toContain(
        expectDefined(info.authToken, 'discovery auth token')
      )
    } finally {
      await a.close()
      await b.close()
    }
  }, 15000)

  test("closing one server does not delete another server's discovery file", async () => {
    if (isUnix) await mkdir(SOCKET_DIR, { recursive: true })
    const { getDiscoveryPath } = await import('#mcp/transport/paths')

    const a = await startServer({
      httpPort: 0,
      withTcp: true,
      socketPath: testSocketPath(),
      authToken: 'token-a',
      enableEval: false,
      mcpRoot: null
    })
    let b: ServerHandle | undefined
    try {
      b = await startServer({
        httpPort: 0,
        withTcp: true,
        socketPath: testSocketPath(),
        authToken: 'token-b',
        enableEval: false,
        mcpRoot: null
      })
    } catch (err) {
      await a.close()
      throw err
    }

    try {
      // Close server a — its discovery cleanup should NOT remove the file
      // because server b still owns it (different auth token).
      await a.close()

      // Server b should still be healthy and reachable.
      const bHealth = await readHealth(await fetch(`http://127.0.0.1:${b.httpPort}/health`))
      expect(bHealth.status).toBe('no_app')

      // Discovery file should still exist (owned by server b now).
      const discoveryPath = await getDiscoveryPath()
      const file = Bun.file(discoveryPath)
      expect(await file.exists()).toBe(true)
      const info = expectDefined(parseDiscoveryInfo(await file.text()), 'discovery file')
      expect(info.authToken).toBe('token-b')
    } finally {
      await b.close()
    }
  }, 15000)
})

describe('MCP sessions as agents', () => {
  async function withAgentClient(
    headers: Record<string, string>,
    run: (
      client: Client,
      browser: MockBrowser,
      transport: StreamableHTTPClientTransport
    ) => Promise<void>
  ) {
    if (isUnix) await mkdir(SOCKET_DIR, { recursive: true })
    const handle = await startServer({
      httpPort: 0,
      withTcp: true,
      socketPath: testSocketPath(),
      authToken: TEST_CLIENT_AUTH_TOKEN,
      enableEval: false,
      mcpRoot: null
    })
    const httpPort = expectDefined(handle.httpPort, 'TCP port')
    const browser = await connectMockBrowser(httpPort, new SceneGraph(), TEST_CLIENT_AUTH_TOKEN)
    try {
      await waitForBrowserRegistration(httpPort)
      const client = new Client({ name: 'test-client', version: '0.0.0' })
      const transport = new StreamableHTTPClientTransport(
        new URL(`http://127.0.0.1:${httpPort}/mcp`),
        {
          requestInit: {
            headers: { Authorization: `Bearer ${TEST_CLIENT_AUTH_TOKEN}`, ...headers }
          }
        }
      )
      await client.connect(transport)
      await run(client, browser, transport)
    } finally {
      browser.close()
      await handle.close()
    }
  }

  function agentOf(browser: MockBrowser): unknown {
    const request = browser.requests.find((item) => item.command === 'tool')
    return (request?.args as { agent?: unknown } | undefined)?.agent
  }

  test('every resumed call carries its predecessor even if the open notice is lost', async () => {
    const resumes = '123e4567-e89b-12d3-a456-426614174000'
    await withAgentClient({ 'x-openpencil-resumes': resumes }, async (client, browser) => {
      await client.callTool({ name: 'get_page_tree', arguments: {} })
      expect(agentOf(browser)).toMatchObject({ resumes })
    })
  })

  test('a tool call names its session and client, so the app can show it as an agent', async () => {
    await withAgentClient({}, async (client, browser) => {
      await client.callTool({ name: 'get_page_tree', arguments: {} })
      expect(agentOf(browser)).toMatchObject({ kind: 'mcp', client: 'test-client' })
      expect((agentOf(browser) as { session: unknown }).session).toBeString()
    })
  })

  test("the app's ACP chat marks its session, and closing the session tells the app", async () => {
    await withAgentClient({ [MCP_AGENT_HEADER]: 'acp' }, async (client, browser, transport) => {
      await client.callTool({ name: 'get_page_tree', arguments: {} })
      const agent = agentOf(browser) as { session: string; kind: string }
      expect(agent.kind).toBe('acp')

      await transport.terminateSession()
      const closed = () => browser.requests.find((item) => item.command === 'agent_session_closed')
      // The notice reaches the app over its socket after the DELETE is answered.
      for (let attempt = 0; attempt < 50 && !closed(); attempt++) await Bun.sleep(10)
      // A client that ends its own session leaves for good: nothing is kept for a successor.
      expect(closed()?.args).toEqual({ session: agent.session, evicted: false })
    })
  })

  function openedNotice(browser: MockBrowser) {
    return browser.requests.find((item) => item.command === 'agent_session_opened')
  }

  test("an ACP chat's session tells the app it opened, naming the chat", async () => {
    const chat = '0123456789abcdef0123456789abcdef'
    await withAgentClient(
      { [MCP_AGENT_HEADER]: 'acp', [MCP_CHAT_HEADER]: chat },
      async (client, browser) => {
        // The notice reaches the app over its socket after initialize is answered.
        for (let attempt = 0; attempt < 50 && !openedNotice(browser); attempt++) {
          await Bun.sleep(10)
        }
        expect(openedNotice(browser)?.args).toMatchObject({ kind: 'acp', chat })
        await client.callTool({ name: 'get_page_tree', arguments: {} })
        const agent = agentOf(browser) as { session: string }
        expect(openedNotice(browser)?.args).toMatchObject({ session: agent.session })
      }
    )
  })

  function toolRequests(browser: MockBrowser): unknown[] {
    return browser.requests
      .filter((item) => item.command === 'tool')
      .map((item) => (item.args as { name?: unknown }).name)
  }

  test('a session asking for call_mcp_tool runs tools through it, checking their arguments', async () => {
    await withAgentClient(
      { [MCP_AGENT_HEADER]: 'acp', [MCP_DEFERS_TOOLS_HEADER]: '1' },
      async (client, browser) => {
        const { tools } = await client.listTools()
        expect(tools.map((tool) => tool.name)).toContain('call_mcp_tool')
        const call = (toolName: string, args: Record<string, unknown>) =>
          client.callTool({ name: 'call_mcp_tool', arguments: { toolName, arguments: args } })

        const created = await call('create_shape', {
          type: 'FRAME',
          x: 0,
          y: 0,
          width: 200,
          height: 100
        })
        expect(created.isError).toBeFalsy()
        expect((await call('create_shape', { type: 'FRAME', width: 'wide' })).isError).toBe(true)
        // eval is off on this server, so it is not a tool the session can reach.
        expect((await call('eval', { code: '1' })).isError).toBe(true)
        expect(toolRequests(browser)).toEqual(['create_shape'])
      }
    )
  })

  test('a session whose client defers tools sees no target fields, and calls still take them', async () => {
    await withAgentClient(
      { [MCP_AGENT_HEADER]: 'acp', [MCP_DEFERS_TOOLS_HEADER]: '1' },
      async (client, browser) => {
        const { tools } = await client.listTools()
        const getNode = tools.find((tool) => tool.name === 'get_node')
        expect(Object.keys(getNode?.inputSchema.properties ?? {})).toEqual(['id', 'depth'])
        await client.callTool({ name: 'get_page_tree', arguments: { document_id: 'doc-2' } })
        const request = browser.requests.find((item) => item.command === 'tool')
        expect(request?.args).toMatchObject({ document_id: 'doc-2', name: 'get_page_tree' })
      }
    )
  })

  test('other sessions do not get call_mcp_tool', async () => {
    await withAgentClient({ [MCP_AGENT_HEADER]: 'acp' }, async (client) => {
      const { tools } = await client.listTools()
      expect(tools.map((tool) => tool.name)).not.toContain('call_mcp_tool')
    })
  })

  test("an ACP chat's tool call names the chat and the call's id in it", async () => {
    const chat = '0123456789abcdef0123456789abcdef'
    await withAgentClient(
      { [MCP_AGENT_HEADER]: 'acp', [MCP_CHAT_HEADER]: chat },
      async (client, browser) => {
        // Codex sends its call id as `callId`, Claude Code as `claudecode/toolUseId`.
        await client.callTool({
          name: 'get_page_tree',
          arguments: {},
          _meta: { callId: 'exec-1' }
        })
        await client.callTool({
          name: 'get_page_tree',
          arguments: {},
          _meta: { 'claudecode/toolUseId': 'toolu_1' }
        })
        const agents = browser.requests
          .filter((item) => item.command === 'tool')
          .map((item) => (item.args as { agent?: unknown }).agent)
        expect(agents).toMatchObject([
          { kind: 'acp', chat, call: 'exec-1' },
          { kind: 'acp', chat, call: 'toolu_1' }
        ])
      }
    )
  })

  test("an ACP chat's document commands name the chat, so they reach its document", async () => {
    const chat = '0123456789abcdef0123456789abcdef'
    await withAgentClient(
      { [MCP_AGENT_HEADER]: 'acp', [MCP_CHAT_HEADER]: chat },
      async (client, browser) => {
        await client.callTool({ name: 'undo', arguments: {} })
        await client.callTool({ name: 'save_document', arguments: {} })
        await client.callTool({ name: 'close_document', arguments: { unsaved: 'discard' } })
        const commands = browser.requests.filter((item) =>
          ['undo', 'save_document', 'close_document'].includes(item.command)
        )
        expect(commands.map((item) => item.args)).toMatchObject([
          { agent: { kind: 'acp', chat } },
          { agent: { kind: 'acp', chat } },
          { agent: { kind: 'acp', chat }, unsaved: 'discard' }
        ])
      }
    )
  })

  test('a chat header that is not a chat id is not forwarded', async () => {
    await withAgentClient(
      { [MCP_AGENT_HEADER]: 'acp', [MCP_CHAT_HEADER]: 'not hex' },
      async (_client, browser) => {
        for (let attempt = 0; attempt < 50 && !openedNotice(browser); attempt++) {
          await Bun.sleep(10)
        }
        const notice = expectDefined(openedNotice(browser), 'agent_session_opened notice')
        expect(notice.args).not.toHaveProperty('chat')
      }
    )
  })
})
