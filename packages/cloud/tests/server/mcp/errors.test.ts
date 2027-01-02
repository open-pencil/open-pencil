import { describe, expect, test } from 'bun:test'

import { CLOUD_AGENT_PAIRING_TOKEN_PREFIX, CLOUD_MCP_PATH } from '#cloud/contract'
import { createMCPRoutes } from '#cloud/server/mcp/routes'
import {
  CLIENT_CAPABILITIES_META_KEY,
  CLIENT_INFO_META_KEY,
  PROTOCOL_VERSION_META_KEY
} from '@modelcontextprotocol/server'

const PROTOCOL_VERSION = '2026-07-28'

/** The endpoint for a paired tab, which needs no account, and the errors it reports. */
function endpoint(publicURL = 'https://cloud.example.com') {
  const reported: string[] = []
  const routes = createMCPRoutes({
    publicURL,
    fetchAPI: () => new Response(null, { status: 404 }),
    oauth: false,
    callPairedTool: async () => ({ ok: true, result: null }),
    onError: (error) => reported.push(error.message)
  })
  const post = (headers: Record<string, string>, version = PROTOCOL_VERSION) =>
    routes.request(CLOUD_MCP_PATH, {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${CLOUD_AGENT_PAIRING_TOKEN_PREFIX}test`,
        Accept: 'application/json, text/event-stream',
        'Content-Type': 'application/json',
        'Mcp-Protocol-Version': version,
        ...headers
      },
      body: JSON.stringify({
        jsonrpc: '2.0',
        id: 1,
        method: 'server/discover',
        params: {
          _meta: {
            [PROTOCOL_VERSION_META_KEY]: version,
            [CLIENT_INFO_META_KEY]: { name: 'test', version: '1.0.0' },
            [CLIENT_CAPABILITIES_META_KEY]: {}
          }
        }
      })
    })
  return { post, reported }
}

describe('MCP endpoint errors', () => {
  test('refuses a request without its method header and reports no server error', async () => {
    const { post, reported } = endpoint()
    const response = await post({})
    expect(response.status).toBe(400)
    expect(await response.text()).toContain('Mcp-Method')
    expect(reported).toEqual([])
  })

  test('refuses other malformed requests and reports no server error', async () => {
    const { post, reported } = endpoint()
    expect((await post({ 'Content-Type': 'text/plain' })).status).toBe(415)
    expect((await post({ 'Mcp-Method': 'server/discover' }, '2099-01-01')).status).toBe(400)
    expect(reported).toEqual([])
  })

  test('reports a failure of the server itself', async () => {
    // The server's icons cannot be addressed without a valid public URL.
    const { post, reported } = endpoint('not a URL')
    expect((await post({ 'Mcp-Method': 'server/discover' })).status).toBe(500)
    expect(reported).toHaveLength(1)
  })
})
