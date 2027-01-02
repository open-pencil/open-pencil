import { describe, expect, test } from 'bun:test'

import { Client, StreamableHTTPClientTransport } from '@modelcontextprotocol/client'

import {
  MCP_AGENT_HEADER,
  MCP_DEFERS_TOOLS_HEADER,
  MCP_CHAT_HEADER
} from '@open-pencil/core/constants'
import { SceneGraph } from '@open-pencil/scene-graph'
import { expectDefined } from '@open-pencil/test-support/assert'

import { startServer } from '#mcp/server'

import { TEST_CLIENT_AUTH_TOKEN } from '../helpers/client'
import {
  connectMockBrowser,
  waitForBrowserRegistration,
  type MockBrowser,
  useSocketDir
} from '../helpers/server'

const nextSocketPath = useSocketDir('agents')

describe('MCP sessions as agents', () => {
  async function withAgentClient(
    headers: Record<string, string>,
    run: (
      client: Client,
      browser: MockBrowser,
      transport: StreamableHTTPClientTransport
    ) => Promise<void>
  ) {
    const handle = await startServer({
      httpPort: 0,
      withTcp: true,
      socketPath: nextSocketPath(),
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
