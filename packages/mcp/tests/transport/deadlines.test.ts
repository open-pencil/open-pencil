import { describe, expect, test } from 'bun:test'

import { ALL_TOOLS, SLOW_TOOL_DEADLINE_MS, toolDeadline } from '@open-pencil/core/tools'

import {
  APP_RPC_DEADLINE_MS,
  appRPCDeadline,
  CLIENT_RPC_DEADLINE_MS,
  clientRPCDeadline,
  SERVER_RPC_DEADLINE_MS,
  serverRPCDeadline
} from '#mcp/transport/deadlines'

function toolCall(name: string): Record<string, unknown> {
  return { command: 'tool', args: { name, args: {} } }
}

describe('RPC deadlines', () => {
  test('gives a tool that waits on a model or a page its own deadline at every layer', () => {
    for (const name of ['generate_image', 'generate_vector', 'import_web_page']) {
      const body = toolCall(name)
      const direct = { method: 'tools/call', params: { name } }
      const deferred = {
        method: 'tools/call',
        params: { name: 'call_mcp_tool', arguments: { toolName: name } }
      }
      for (const message of [direct, deferred]) {
        expect(serverRPCDeadline(message)).toBe(serverRPCDeadline(body))
        expect(clientRPCDeadline(message)).toBe(clientRPCDeadline(body))
      }
      expect(appRPCDeadline(body)).toBe(SLOW_TOOL_DEADLINE_MS)
      expect(serverRPCDeadline(body)).toBe(
        SLOW_TOOL_DEADLINE_MS + SERVER_RPC_DEADLINE_MS - APP_RPC_DEADLINE_MS
      )
      expect(clientRPCDeadline(body)).toBeGreaterThan(serverRPCDeadline(body))
    }
  })

  test('keeps the usual deadlines for other tools and commands', () => {
    for (const body of [toolCall('get_page_tree'), { command: 'list_documents', args: {} }, {}]) {
      expect(appRPCDeadline(body)).toBe(APP_RPC_DEADLINE_MS)
      expect(serverRPCDeadline(body)).toBe(SERVER_RPC_DEADLINE_MS)
      expect(clientRPCDeadline(body)).toBe(CLIENT_RPC_DEADLINE_MS)
    }
  })

  test('lets only async tools set their own deadline', () => {
    for (const def of ALL_TOOLS) {
      if (toolDeadline(def) !== undefined) expect(def.execution.kind).toBe('async')
    }
  })
})
