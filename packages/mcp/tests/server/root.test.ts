import { describe, expect, test } from 'bun:test'
import { mkdir, readFile, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'

import { Client, StreamableHTTPClientTransport } from '@modelcontextprotocol/client'

import { SceneGraph } from '@open-pencil/scene-graph'

import { startServer } from '#mcp/server'

import { parseResult } from '../helpers/client'
import {
  connectMockBrowser,
  waitForBrowserRegistration,
  type MockBrowser,
  TEST_AUTH_TOKEN,
  useSocketDir
} from '../helpers/server'

const nextSocketPath = useSocketDir('root')

const TEST_MCP_ROOT = join(tmpdir(), 'open-pencil-mcp-root')

describe('MCP server with mcpRoot', () => {
  async function withMCPRootServer(
    mcpRoot: string | null,
    fn: (client: Client, browser: MockBrowser, graph: SceneGraph, httpPort: number) => Promise<void>
  ) {
    if (mcpRoot) await mkdir(mcpRoot, { recursive: true })
    const handle = await startServer({
      httpPort: 0,
      withTcp: true,
      socketPath: nextSocketPath(),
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
