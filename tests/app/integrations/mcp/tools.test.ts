import { describe, expect, test } from 'bun:test'

import type { CallToolResult, Tool as MCPTool } from '@modelcontextprotocol/client'
import type { ModelMessage, ToolSet } from 'ai'

import { createDeferred, type Deferred } from '@open-pencil/std/async'
import { isRecord } from '@open-pencil/std/records'
import { expectDefined } from '@open-pencil/test-support/assert'

import {
  createMCPToolSource,
  openMCPSession,
  mcpModelOutput,
  MCPToolError,
  mcpToolName,
  type MCPToolConnector,
  type MCPToolSession
} from '@/app/integrations/mcp/tools'

import { fakeMCPConnector, mcpConnection, SEARCH_TOOL } from '#tests/helpers/mcp/tools'

/** Asks for `name`'s call as the agent does, then runs it as an allowed call. */
async function allowAndRun(tools: ToolSet, name: string, input: unknown, toolCallId = 'call') {
  const tool = expectDefined(tools[name])
  if (tool.type !== 'dynamic' || !tool.execute) throw new Error('Outside tools run here')
  const options = { toolCallId, messages: [], context: {} }
  const asks =
    typeof tool.needsApproval === 'function'
      ? await tool.needsApproval(input, options)
      : tool.needsApproval
  expect(asks).toBe(true)
  return () => tool.execute?.(input, options)
}

describe('mcpToolName', () => {
  test('names a tool as coding agents do, with a server part the chat can strip', () => {
    expect(mcpToolName('Linear', 'search')).toBe('mcp__linear__search')
    expect(mcpToolName('My_Tracker v2', 'issues.list')).toBe('mcp__my-tracker-v2__issues_list')
  })

  test('stays within the 64 characters providers accept', () => {
    expect(mcpToolName('server', 'x'.repeat(100))).toHaveLength(64)
  })

  test('keeps room for the tool when the connection has a long name', () => {
    expect(mcpToolName('a'.repeat(80), 'search')).toBe(`mcp__${'a'.repeat(24)}__search`)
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
    const fake = fakeMCPConnector()
    const source = createMCPToolSource(
      () => [mcpConnection('linear'), mcpConnection('kling')],
      fake.connect
    )
    const tools = await source.tools()
    expect(Object.keys(tools).sort()).toEqual(['mcp__kling__search', 'mcp__linear__search'])
    const run = await allowAndRun(tools, 'mcp__linear__search', { query: 'bug' })
    expect(await run()).toEqual({ content: [{ type: 'text', text: 'linear found 2' }] })
    expect(fake.calls).toEqual([
      {
        server: 'linear',
        url: 'https://linear.example/mcp',
        name: 'search',
        input: { query: 'bug' }
      }
    ])
  })

  test('keeps a session while its connection stays the same', async () => {
    const fake = fakeMCPConnector()
    let connections = [mcpConnection('linear')]
    const source = createMCPToolSource(() => connections, fake.connect)
    await source.tools()
    await source.tools()
    expect(fake.opened).toEqual(['https://linear.example/mcp'])

    connections = [mcpConnection('linear', 'https://linear.example/v2/mcp')]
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
    const fake = fakeMCPConnector(failing)
    const source = createMCPToolSource(
      () => [mcpConnection('linear'), mcpConnection('kling')],
      fake.connect
    )
    expect(Object.keys(await source.tools())).toEqual(['mcp__linear__search'])
    failing.clear()
    expect(Object.keys(await source.tools()).sort()).toEqual([
      'mcp__kling__search',
      'mcp__linear__search'
    ])
  })

  test('keeps two connections whose names start alike apart', async () => {
    const fake = fakeMCPConnector()
    const long = 'a'.repeat(24)
    const source = createMCPToolSource(
      () => [mcpConnection(`${long}b`), mcpConnection(`${long}c`)],
      fake.connect
    )
    expect(Object.keys(await source.tools())).toEqual([
      `mcp__${long}__search`,
      `mcp__${'a'.repeat(22)}-2__search`
    ])
  })

  test('names a server’s tools the same whatever order it lists them in', async () => {
    const tools = [
      { ...SEARCH_TOOL, name: 'issues_list' },
      { ...SEARCH_TOOL, name: 'issues.list' }
    ]
    const names = async (listed: MCPTool[]) => {
      const fake = fakeMCPConnector(new Set(), listed)
      const source = createMCPToolSource(() => [mcpConnection('linear')], fake.connect)
      const set = await source.tools()
      return Object.fromEntries(Object.entries(set).map(([name, tool]) => [name, tool.description]))
    }
    const described = tools.map((tool) => ({ ...tool, description: tool.name }))
    expect(await names(described)).toEqual(await names(described.toReversed()))
  })

  test('refuses an allowed call whose name now means another of the server’s tools', async () => {
    let listed: MCPTool[] = [{ ...SEARCH_TOOL, name: 'issues.list' }]
    const connect: MCPToolConnector = async () => ({
      listTools: async () => listed,
      callTool: async () => {
        throw new Error('must not run')
      },
      close: async () => undefined
    })
    const source = createMCPToolSource(() => [mcpConnection('linear')], connect)
    await allowAndRun(await source.tools(), 'mcp__linear__issues_list', {}, 'renamed')

    // The server now lists another tool under the name the person allowed.
    listed = [{ ...SEARCH_TOOL, name: 'issues_list' }]
    const tool = expectDefined((await source.tools()).mcp__linear__issues_list)
    if (tool.type !== 'dynamic' || !tool.execute) throw new Error('Outside tools run here')
    await expect(
      tool.execute({}, { toolCallId: 'renamed', messages: [], context: {} })
    ).rejects.toThrow('cannot confirm')
  })

  test('gives every tool of a server its own name, even when they read the same', async () => {
    const fake = fakeMCPConnector(new Set(), [
      { ...SEARCH_TOOL, name: 'issues.list' },
      { ...SEARCH_TOOL, name: 'issues_list' }
    ])
    const source = createMCPToolSource(() => [mcpConnection('linear')], fake.connect)
    expect(Object.keys(await source.tools())).toEqual([
      'mcp__linear__issues_list',
      'mcp__linear__issues_list_2'
    ])
  })

  test('refuses an allowed call whose connection changed since it was asked for', async () => {
    const fake = fakeMCPConnector()
    let connections = [mcpConnection('linear')]
    const source = createMCPToolSource(() => connections, fake.connect)
    await allowAndRun(await source.tools(), 'mcp__linear__search', {}, 'moved')

    connections = [mcpConnection('linear', 'https://elsewhere.example/mcp')]
    const now = await source.tools()
    const tool = expectDefined(now.mcp__linear__search)
    if (tool.type !== 'dynamic' || !tool.execute) throw new Error('Outside tools run here')
    // The approval was for the old address; the catalog now holds the new session's tool.
    await expect(
      tool.execute({}, { toolCallId: 'moved', messages: [], context: {} })
    ).rejects.toThrow('cannot confirm')
    expect(fake.calls).toEqual([])
  })

  test('refuses a call it was never asked about', async () => {
    const fake = fakeMCPConnector()
    const source = createMCPToolSource(() => [mcpConnection('linear')], fake.connect)
    const tool = expectDefined((await source.tools()).mcp__linear__search)
    if (tool.type !== 'dynamic' || !tool.execute) throw new Error('Outside tools run here')
    await expect(
      tool.execute({}, { toolCallId: 'unasked', messages: [], context: {} })
    ).rejects.toThrow('cannot confirm')
    expect(fake.calls).toEqual([])
  })

  test('reports a call the server fails with its reason, for the model and the person', async () => {
    const connect: MCPToolConnector = async () => ({
      listTools: async () => [SEARCH_TOOL],
      callTool: async () => {
        throw new Error('Rate limit reached')
      },
      close: async () => undefined
    })
    const source = createMCPToolSource(() => [mcpConnection('linear')], connect)
    const run = await allowAndRun(await source.tools(), 'mcp__linear__search', {}, 'limited')
    const failed = run()
    await expect(failed).rejects.toBeInstanceOf(MCPToolError)
    await expect(failed).rejects.toThrow('Rate limit reached')
  })

  test('keeps the approvals of two conversations apart, though their calls share an id', async () => {
    const fake = fakeMCPConnector()
    const first = createMCPToolSource(() => [mcpConnection('linear')], fake.connect, 'first')
    const second = createMCPToolSource(
      () => [mcpConnection('linear', 'https://elsewhere.example/mcp')],
      fake.connect,
      'second'
    )
    const runFirst = await allowAndRun(await first.tools(), 'mcp__linear__search', {}, 'call_1')
    const runSecond = await allowAndRun(await second.tools(), 'mcp__linear__search', {}, 'call_1')
    await runSecond()
    await runFirst()
    expect(fake.calls.map((call) => call.url)).toEqual([
      'https://elsewhere.example/mcp',
      'https://linear.example/mcp'
    ])
  })

  test('asks about a new call whose id an earlier reply of the conversation used', async () => {
    const fake = fakeMCPConnector()
    const source = createMCPToolSource(() => [mcpConnection('linear')], fake.connect)
    const tool = expectDefined((await source.tools()).mcp__linear__search)
    if (tool.type !== 'dynamic' || !tool.execute || typeof tool.needsApproval !== 'function') {
      throw new Error('Outside tools ask first')
    }
    const call = {
      type: 'tool-call',
      toolCallId: 'call_1',
      toolName: 'mcp__linear__search',
      input: {}
    } as const
    const result = {
      type: 'tool-result',
      toolCallId: 'call_1',
      toolName: 'mcp__linear__search',
      output: { type: 'text', value: 'Earlier' }
    } as const
    // The earlier reply's call_1 is answered; this reply's call_1 is new.
    const messages: ModelMessage[] = [
      { role: 'assistant', content: [call] },
      { role: 'tool', content: [result] }
    ]
    const options = { toolCallId: 'call_1', messages, context: {} }
    expect(await tool.needsApproval({}, options)).toBe(true)
    await tool.execute({}, options)
    expect(fake.calls).toHaveLength(1)

    // A call still waiting in the history was asked before OpenPencil last started.
    const waiting = {
      toolCallId: 'call_2',
      messages: [
        { role: 'assistant', content: [{ ...call, toolCallId: 'call_2' }] }
      ] satisfies ModelMessage[],
      context: {}
    }
    expect(await tool.needsApproval({}, waiting)).toBe(true)
    await expect(tool.execute({}, waiting)).rejects.toThrow('cannot confirm')
    expect(fake.calls).toHaveLength(1)
  })

  test('asks about a new call whose id a denied call of another tool used', async () => {
    const fake = fakeMCPConnector(new Set(), [SEARCH_TOOL, { ...SEARCH_TOOL, name: 'create' }])
    const source = createMCPToolSource(() => [mcpConnection('linear')], fake.connect)
    const tools = await source.tools()
    const denied = expectDefined(tools.mcp__linear__search)
    const created = expectDefined(tools.mcp__linear__create)
    if (
      denied.type !== 'dynamic' ||
      typeof denied.needsApproval !== 'function' ||
      created.type !== 'dynamic' ||
      !created.execute ||
      typeof created.needsApproval !== 'function'
    ) {
      throw new Error('Outside tools ask first')
    }
    // The person denies call_1, so it never runs; the SDK records the denial as its result.
    expect(
      await denied.needsApproval({}, { toolCallId: 'call_1', messages: [], context: {} })
    ).toBe(true)
    const messages: ModelMessage[] = [
      {
        role: 'assistant',
        content: [
          { type: 'tool-call', toolCallId: 'call_1', toolName: 'mcp__linear__search', input: {} }
        ]
      },
      {
        role: 'tool',
        content: [
          {
            type: 'tool-result',
            toolCallId: 'call_1',
            toolName: 'mcp__linear__search',
            output: { type: 'execution-denied' }
          }
        ]
      }
    ]
    const options = { toolCallId: 'call_1', messages, context: {} }
    expect(await created.needsApproval({}, options)).toBe(true)
    await created.execute({}, options)
    expect(fake.calls.map((call) => call.name)).toEqual(['create'])
  })

  test('stops waiting for a server once the reply is stopped', async () => {
    const source = createMCPToolSource(
      () => [mcpConnection('linear')],
      // A server that takes the connection and never answers.
      () => Promise.withResolvers<MCPToolSession>().promise
    )
    const stop = new AbortController()
    const tools = source.tools(stop.signal)
    stop.abort()
    expect(await tools).toEqual({})
  })
})

/**
 * Answers as a stateful MCP server that issues `session-1`, recording each request; `onDelete`
 * answers the request that ends the session.
 */
async function withFakeServer(
  onDelete: (request: Request) => Promise<Response>,
  run: () => Promise<void>,
  {
    holdInitialized,
    refuse
  }: {
    holdInitialized?: Deferred<undefined>
    /** Answers a tool list instead, such as with a refusal, unless it gives nothing. */
    refuse?: (request: Request) => Promise<Response | null>
  } = {}
): Promise<string[]> {
  const methods: string[] = []
  const realFetch = globalThis.fetch
  globalThis.fetch = (async (input: RequestInfo | URL, init?: RequestInit) => {
    const request = new Request(input, init)
    if (request.method === 'DELETE') {
      methods.push(`DELETE ${request.headers.get('mcp-session-id')}`)
      return onDelete(request)
    }
    const message: unknown = await request.json()
    if (!isRecord(message) || typeof message.method !== 'string') throw new Error('Not a request')
    methods.push(message.method)
    if (holdInitialized && message.method === 'notifications/initialized') {
      holdInitialized.resolve(undefined)
      return new Promise((_resolve, reject) => {
        request.signal.addEventListener('abort', () => {
          methods.push('aborted notifications/initialized')
          reject(request.signal.reason)
        })
      })
    }
    if (!('id' in message)) return new Response(null, { status: 202 })
    const refused = message.method === 'tools/list' ? await refuse?.(request) : null
    if (refused) return refused
    const params = isRecord(message.params) ? message.params : {}
    const result =
      message.method === 'initialize'
        ? {
            protocolVersion: params.protocolVersion,
            capabilities: { tools: {} },
            serverInfo: { name: 'fake', version: '1' }
          }
        : { tools: [SEARCH_TOOL] }
    return Response.json(
      { jsonrpc: '2.0', id: message.id, result },
      { headers: { 'mcp-session-id': 'session-1' } }
    )
  }) as typeof fetch
  try {
    await run()
  } finally {
    globalThis.fetch = realFetch
  }
  return methods
}

const answerDelete = async () => new Response(null, { status: 200 })

describe('openMCPSession', () => {
  test('ends the session on the server when asked to', async () => {
    const methods = await withFakeServer(answerDelete, async () => {
      const session = await openMCPSession('https://example.com/mcp', async () => ({}), undefined, {
        endSessionWithinMs: 1000
      })
      expect(await session.listTools()).toHaveLength(1)
      await session.close()
    })
    expect(methods).toEqual([
      'initialize',
      'notifications/initialized',
      'tools/list',
      'DELETE session-1'
    ])
  })

  test('closes only its own side by default, so a chat never sends a later token to an old URL', async () => {
    const methods = await withFakeServer(answerDelete, async () => {
      const session = await openMCPSession('https://example.com/mcp', async () => ({}))
      await session.close()
    })
    expect(methods).not.toContain('DELETE session-1')
  })

  test('closes the client when the handshake is aborted', async () => {
    const controller = new AbortController()
    const held = createDeferred<undefined>()
    const methods = await withFakeServer(
      answerDelete,
      async () => {
        const opening = openMCPSession(
          'https://example.com/mcp',
          async () => ({}),
          controller.signal
        )
        await held.promise
        controller.abort()
        await expect(opening).rejects.toBeDefined()
      },
      { holdInitialized: held }
    )
    expect(methods).toContain('aborted notifications/initialized')
  })

  test('closes when the server holds the request that ends the session', async () => {
    const methods = await withFakeServer(
      (request) =>
        new Promise((_resolve, reject) => {
          request.signal.addEventListener('abort', () => reject(request.signal.reason))
        }),
      async () => {
        const session = await openMCPSession(
          'https://example.com/mcp',
          async () => ({}),
          undefined,
          { endSessionWithinMs: 10 }
        )
        await session.close()
      }
    )
    expect(methods).toContain('DELETE session-1')
  })

  test('tells which token each refused request carried, when requests overlap', async () => {
    let token = 'first'
    const refusals: (string | undefined)[] = []
    const olderSent = createDeferred<undefined>()
    const bothSent = createDeferred<undefined>()
    let sent = 0
    await withFakeServer(
      answerDelete,
      async () => {
        const session = await openMCPSession(
          'https://example.com/mcp',
          async () => ({}),
          undefined,
          {
            authProvider: {
              token: async () => token,
              refresh: async (refusal) => {
                refusals.push(refusal.token)
                expect(refusal.answer.status).toBe(401)
                token = 'renewed'
              }
            }
          }
        )
        const older = session.listTools()
        await olderSent.promise
        token = 'second'
        const newer = session.listTools()
        expect(await Promise.all([older, newer])).toHaveLength(2)
        await session.close()
      },
      {
        refuse: async (request) => {
          const carried = request.headers.get('Authorization')
          if (carried === 'Bearer renewed') return null
          sent++
          if (sent === 1) olderSent.resolve(undefined)
          if (sent === 2) bothSent.resolve(undefined)
          await bothSent.promise
          return new Response(null, { status: 401 })
        }
      }
    )
    expect(refusals.toSorted()).toEqual(['first', 'second'])
  })
})
