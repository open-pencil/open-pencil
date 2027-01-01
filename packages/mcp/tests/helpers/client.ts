import { Client, StreamableHTTPClientTransport } from '@modelcontextprotocol/client'

import { SceneGraph } from '@open-pencil/scene-graph'

import { startServer } from '#mcp/server'
import type { MCPToolScope } from '#mcp/tool/scope'

import { connectMockBrowser, waitForBrowserRegistration, type MockBrowser } from './server'

export const TEST_CLIENT_AUTH_TOKEN = 'test-client-token'

/** A server at `socketPath` with a mock app attached and a client connected over HTTP. */
export async function createTestClient(
  socketPath: string | null,
  disabledTools: string[] = [],
  scope: MCPToolScope = 'document'
) {
  const authToken = TEST_CLIENT_AUTH_TOKEN
  const handle = await startServer({
    httpPort: 0,
    withTcp: true,
    socketPath,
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

/** What a tool answered, read from its text. */
export function parseResult(result: { content: { type: string; text?: string }[] }): unknown {
  const textContent = result.content.find((c) => c.type === 'text')
  return textContent?.text ? JSON.parse(textContent.text) : null
}
