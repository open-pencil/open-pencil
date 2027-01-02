import { describe, expect, test, beforeEach, afterEach } from 'bun:test'

import type { Client } from '@modelcontextprotocol/client'
import * as v from 'valibot'

import type { SceneGraph } from '@open-pencil/scene-graph'
import { MAX_LAYOUT_SPACING } from '@open-pencil/scene-graph/layout'

import { createToolDescriptors, getMCPToolDefinitions } from '#mcp/tool/manifest'

import { TEST_CLIENT_AUTH_TOKEN, createTestClient, parseResult } from '../helpers/client'
import { readHealth, useSocketDir } from '../helpers/server'

const nextSocketPath = useSocketDir('tools')

test('MCP exposure exclusions apply to both descriptors and registered tools', async () => {
  const def = getMCPToolDefinitions().find((tool) => tool.name === 'get_page_tree')
  if (!def) throw new Error('Missing tool fixture')
  const previous = def.exposure
  let context: Awaited<ReturnType<typeof createTestClient>> | undefined
  try {
    def.exposure = { ...previous, mcp: false }
    expect(createToolDescriptors(false).some((tool) => tool.name === def.name)).toBe(false)
    context = await createTestClient(nextSocketPath())
    const { tools } = await context.client.listTools()
    expect(tools.some((tool) => tool.name === def.name)).toBe(false)
  } finally {
    def.exposure = previous
    await context?.close()
  }
})

describe('MCP server', () => {
  let client: Client
  let graph: SceneGraph
  let cleanup: (() => Promise<void>) | null = null

  beforeEach(async () => {
    try {
      const ctx = await createTestClient(nextSocketPath())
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

    const ctx = await createTestClient(nextSocketPath(), ['create_shape', 'list_documents'])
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
