import { describe, expect, test } from 'bun:test'

import type { CallToolResult, Tool as MCPTool } from '@modelcontextprotocol/client'

import { expectDefined } from '@open-pencil/test-support/assert'

import {
  createMCPToolSource,
  mcpModelOutput,
  mcpToolName,
  type MCPToolConnector,
  type MCPToolSession
} from '@/app/integrations/mcp/tools'
import type { MCPConnection } from '@/app/integrations/mcp/types'

function connection(name: string, url = `https://${name}.example/mcp`): MCPConnection {
  return {
    id: `mcp-${name}`,
    name,
    enabled: true,
    transport: { type: 'streamable-http', url },
    authentication: { type: 'none' }
  }
}

const SEARCH: MCPTool = {
  name: 'search',
  description: 'Search issues',
  inputSchema: { type: 'object', properties: { query: { type: 'string' } } }
}

/** A connector whose servers each offer `SEARCH`, recording what it opens and closes. */
function fakeConnector(failing = new Set<string>()) {
  const opened: string[] = []
  const closed: string[] = []
  const calls: { server: string; name: string; input: unknown }[] = []
  const connect: MCPToolConnector = async (target) => {
    if (failing.has(target.name)) throw new Error('unreachable')
    opened.push(target.transport.url)
    const session: MCPToolSession = {
      listTools: async () => [SEARCH],
      callTool: async (name, input) => {
        calls.push({ server: target.name, name, input })
        return { content: [{ type: 'text', text: `${target.name} found 2` }] }
      },
      close: async () => {
        closed.push(target.transport.url)
      }
    }
    return session
  }
  return { connect, opened, closed, calls }
}

describe('mcpToolName', () => {
  test('names a tool as coding agents do, with a server part the chat can strip', () => {
    expect(mcpToolName('Linear', 'search')).toBe('mcp__linear__search')
    expect(mcpToolName('My_Tracker v2', 'issues.list')).toBe('mcp__my-tracker-v2__issues_list')
  })

  test('stays within the 64 characters providers accept', () => {
    expect(mcpToolName('server', 'x'.repeat(100))).toHaveLength(64)
  })
})

describe('mcpModelOutput', () => {
  test('gives the model text and images from the result', () => {
    const result: CallToolResult = {
      content: [
        { type: 'text', text: 'Rendered' },
        { type: 'image', data: 'aGVsbG8=', mimeType: 'image/png' },
        { type: 'resource_link', uri: 'https://example.com/a.mp4', name: 'a.mp4' }
      ]
    }
    expect(mcpModelOutput(result)).toEqual({
      type: 'content',
      value: [
        { type: 'text', text: 'Rendered' },
        { type: 'file', mediaType: 'image/png', data: { type: 'data', data: 'aGVsbG8=' } },
        { type: 'text', text: 'Resource https://example.com/a.mp4' }
      ]
    })
  })

  test('reports a failed call as an error', () => {
    expect(
      mcpModelOutput({ isError: true, content: [{ type: 'text', text: 'No credits left' }] })
    ).toEqual({ type: 'error-text', value: 'No credits left' })
  })

  test('falls back to structured content when there is no other', () => {
    expect(mcpModelOutput({ content: [], structuredContent: { count: 2 } })).toEqual({
      type: 'json',
      value: { count: 2 }
    })
  })
})

describe('createMCPToolSource', () => {
  test('offers every enabled server’s tools, each waiting for approval', async () => {
    const fake = fakeConnector()
    const source = createMCPToolSource(
      () => [connection('linear'), connection('kling')],
      fake.connect
    )
    const tools = await source.tools()
    expect(Object.keys(tools).sort()).toEqual(['mcp__kling__search', 'mcp__linear__search'])
    const search = expectDefined(tools.mcp__linear__search)
    expect(search.needsApproval).toBe(true)
    if (search.type !== 'dynamic' || !search.execute) throw new Error('Outside tools run here')
    const output = await search.execute(
      { query: 'bug' },
      { toolCallId: 'call', messages: [], context: {} }
    )
    expect(output).toEqual({ content: [{ type: 'text', text: 'linear found 2' }] })
    expect(fake.calls).toEqual([{ server: 'linear', name: 'search', input: { query: 'bug' } }])
  })

  test('keeps a session while its connection stays the same', async () => {
    const fake = fakeConnector()
    let connections = [connection('linear')]
    const source = createMCPToolSource(() => connections, fake.connect)
    await source.tools()
    await source.tools()
    expect(fake.opened).toEqual(['https://linear.example/mcp'])

    connections = [connection('linear', 'https://linear.example/v2/mcp')]
    await source.tools()
    expect(fake.opened).toEqual(['https://linear.example/mcp', 'https://linear.example/v2/mcp'])
    expect(fake.closed).toEqual(['https://linear.example/mcp'])

    connections = []
    expect(await source.tools()).toEqual({})
    await source.close()
    expect(fake.closed).toEqual(['https://linear.example/mcp', 'https://linear.example/v2/mcp'])
  })

  test('leaves out a server it cannot reach and tries it again next time', async () => {
    const failing = new Set(['kling'])
    const fake = fakeConnector(failing)
    const source = createMCPToolSource(
      () => [connection('linear'), connection('kling')],
      fake.connect
    )
    expect(Object.keys(await source.tools())).toEqual(['mcp__linear__search'])
    failing.clear()
    expect(Object.keys(await source.tools()).sort()).toEqual([
      'mcp__kling__search',
      'mcp__linear__search'
    ])
  })
})
