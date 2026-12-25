import { describe, expect, test } from 'bun:test'

import type { MCPCaller } from '#cloud/server/mcp/context'
import { registerDocumentTools } from '#cloud/server/mcp/documents'
import type { McpServer } from '@modelcontextprotocol/server'

import { asDouble } from '@open-pencil/test-support/doubles'

const DOCUMENT = '0b8e6a52-6f8f-4d36-9a52-5d1c0f4e2a11'
const CURSOR = '5f2c9d1e-3b7a-4c8e-8f1d-2a6b9c0e4d73'

type ToolHandler = (args: Record<string, unknown>) => Promise<unknown>

/** The document tools a read-only token gets, with the history queries `list_versions` sends. */
function documentTools() {
  const handlers = new Map<string, ToolHandler>()
  const queries: unknown[] = []
  const server = asDouble<McpServer>({
    registerTool(name: string, _config: unknown, handler: ToolHandler) {
      handlers.set(name, handler)
    }
  })
  const caller = asDouble<MCPCaller>({
    api: {
      versions: {
        async list(input: { query: unknown }) {
          queries.push(input.query)
          return { versions: [], nextCursor: null }
        }
      }
    },
    publicURL: 'http://localhost:8787',
    scopes: ['documents:read'],
    workspaceId: undefined,
    viewTicket: undefined
  })
  registerDocumentTools(server, caller)
  const listVersions = handlers.get('list_versions')
  if (!listVersions) throw new Error('list_versions was not registered')
  return { listVersions, queries }
}

describe('list_versions', () => {
  test('asks for the newest page when no cursor or limit is given', async () => {
    const { listVersions, queries } = documentTools()
    await listVersions({ document_id: DOCUMENT })
    expect(queries).toEqual([{}])
  })

  test('pages through older versions with the cursor and limit it is given', async () => {
    const { listVersions, queries } = documentTools()
    await listVersions({ document_id: DOCUMENT, cursor: CURSOR, limit: 10 })
    expect(queries).toEqual([{ before: CURSOR, limit: '10' }])
  })
})
