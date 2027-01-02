import { describe, expect, test, beforeEach, afterEach } from 'bun:test'

import * as v from 'valibot'

import { expectDefined } from '@open-pencil/test-support/assert'

import { TEST_CLIENT_AUTH_TOKEN, createTestClient } from '../helpers/client'
import { openWs, readNextResponse, useSocketDir } from '../helpers/server'

const nextSocketPath = useSocketDir('scope')

describe('MCP server sharing only the selection', () => {
  let ctx: Awaited<ReturnType<typeof createTestClient>> | null = null

  beforeEach(async () => {
    ctx = await createTestClient(nextSocketPath(), [], 'selection')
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
