import { describe, expect, test } from 'bun:test'

import { ALL_TOOLS, SLOW_TOOL_DEADLINE_MS, toolDeadline } from '@open-pencil/core/tools'

import {
  APP_RPC_DEADLINE_MS,
  APP_TURN_DEADLINE_MS,
  APP_WAIT_DEADLINE_MS,
  appRPCDeadline,
  CLIENT_RPC_DEADLINE_MS,
  clientRPCDeadline,
  DOCUMENT_OPEN_DEADLINE_MS,
  PERSON_WAIT_DEADLINE_MS,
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
        // Each edits: it gets ready, waits for its turn, and runs.
        APP_WAIT_DEADLINE_MS + 2 * SLOW_TOOL_DEADLINE_MS + APP_TURN_DEADLINE_MS
      )
      expect(clientRPCDeadline(body)).toBeGreaterThan(serverRPCDeadline(body))
    }
  })

  test('gives opening a document time to read and render the file at every layer', () => {
    expect(DOCUMENT_OPEN_DEADLINE_MS).toBeGreaterThan(APP_RPC_DEADLINE_MS)
    // The MCP tool sends the app this command; the CLI sends it to the server.
    const command = { command: 'open_document', args: { path: '/designs/large.fig' } }
    expect(appRPCDeadline(command)).toBe(DOCUMENT_OPEN_DEADLINE_MS)
    expect(serverRPCDeadline(command)).toBe(APP_WAIT_DEADLINE_MS + DOCUMENT_OPEN_DEADLINE_MS)
    expect(clientRPCDeadline(command)).toBeGreaterThan(serverRPCDeadline(command))
    const call = { method: 'tools/call', params: { name: 'open_document' } }
    expect(serverRPCDeadline(call)).toBe(
      APP_WAIT_DEADLINE_MS + DOCUMENT_OPEN_DEADLINE_MS + PERSON_WAIT_DEADLINE_MS
    )
  })

  test('keeps the usual deadlines for other tools and commands', () => {
    for (const body of [toolCall('get_page_tree'), { command: 'list_documents', args: {} }, {}]) {
      expect(appRPCDeadline(body)).toBe(APP_RPC_DEADLINE_MS)
      expect(serverRPCDeadline(body)).toBe(SERVER_RPC_DEADLINE_MS)
      expect(clientRPCDeadline(body)).toBe(CLIENT_RPC_DEADLINE_MS)
    }
  })

  test('gives an edit time to get ready and wait for its turn at every layer, and nothing else', () => {
    const editingTool = ALL_TOOLS.find((def) => def.mutates && toolDeadline(def) === undefined)
    if (!editingTool) throw new Error('No editing tool')
    for (const body of [
      toolCall(editingTool.name),
      { method: 'tools/call', params: { name: editingTool.name } },
      { command: 'eval', args: { code: 'return 1' } }
    ]) {
      expect(appRPCDeadline(body)).toBe(APP_RPC_DEADLINE_MS)
      expect(serverRPCDeadline(body)).toBe(
        SERVER_RPC_DEADLINE_MS + APP_RPC_DEADLINE_MS + APP_TURN_DEADLINE_MS
      )
      expect(clientRPCDeadline(body)).toBeGreaterThan(serverRPCDeadline(body))
    }
    for (const body of [toolCall('get_page_tree'), { command: 'list_documents', args: {} }, {}]) {
      expect(serverRPCDeadline(body)).toBe(SERVER_RPC_DEADLINE_MS)
    }
  })

  test('waits for the person on an MCP call that may ask about a file', () => {
    for (const name of ['set_image_fill', 'export_image', 'export_pdf', 'open_document']) {
      const call = { method: 'tools/call', params: { name } }
      expect(serverRPCDeadline(call)).toBe(
        serverRPCDeadline(toolCall(name)) + PERSON_WAIT_DEADLINE_MS
      )
      expect(clientRPCDeadline(call)).toBeGreaterThan(serverRPCDeadline(call))
    }
    // The app's own commands and tools that touch no file never ask.
    expect(serverRPCDeadline({ method: 'tools/call', params: { name: 'get_page_tree' } })).toBe(
      SERVER_RPC_DEADLINE_MS
    )
    expect(serverRPCDeadline(toolCall('export_image'))).toBe(SERVER_RPC_DEADLINE_MS)
  })

  test('lets only async tools set their own deadline', () => {
    for (const def of ALL_TOOLS) {
      if (toolDeadline(def) !== undefined) expect(def.execution.kind).toBe('async')
    }
  })
})
