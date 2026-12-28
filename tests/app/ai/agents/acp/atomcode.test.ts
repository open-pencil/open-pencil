import { describe, expect, test } from 'bun:test'

import type { SessionUpdate, ToolCallUpdate } from '@agentclientprotocol/sdk/unstable'

import { expectDefined } from '@open-pencil/test-support/assert'

import { isOwnToolCall } from '@/app/ai/agents/acp/events'

import { shown, transcript } from '#tests/helpers/ai/acp-transcript'

/** An MCP call as AtomCode 5.3.1 reports it: only the first report names the tool. */
function atomcodeCall(
  title: string,
  status: 'completed' | 'failed',
  content: ToolCallUpdate['content']
): SessionUpdate[] {
  const toolCallId = 'ac-1'
  return [
    { sessionUpdate: 'tool_call', toolCallId, title, rawInput: { id: '1:2' } },
    { sessionUpdate: 'tool_call_update', toolCallId, status: 'in_progress' },
    { sessionUpdate: 'tool_call_update', toolCallId, status, content }
  ]
}

function contentText(value: string) {
  return { type: 'content', content: { type: 'text', text: value } } as const
}

async function shownCall(updates: SessionUpdate[]) {
  const [part] = await transcript(updates)
  return shown(expectDefined(part, 'a tool call'))
}

describe('an AtomCode turn in the chat', () => {
  test('an OpenPencil tool shows by its own name, with the object it returned', async () => {
    const call = await shownCall(
      atomcodeCall('mcp__open-pencil__render', 'completed', [contentText('{"ok":true}')])
    )
    expect(call).toMatchObject({
      type: 'tool-render',
      input: { id: '1:2' },
      state: 'done',
      output: { ok: true }
    })
  })

  test('an exported image shows without the line AtomCode adds about it', async () => {
    const call = await shownCall(
      atomcodeCall('mcp__open-pencil__export_image', 'completed', [
        contentText('MCP image 1: 1x1 pixels (image/png); original resolution preserved.'),
        { type: 'content', content: { type: 'image', data: 'cGl4ZWw=', mimeType: 'image/png' } }
      ])
    )
    expect(call?.output).toEqual({ base64: 'cGl4ZWw=', mimeType: 'image/png' })
  })

  test('a failed OpenPencil tool shows the error it returned', async () => {
    const call = await shownCall(
      atomcodeCall('mcp__open-pencil__render', 'failed', [
        contentText('MCP tool error: {"error":"No node 9:9"}')
      ])
    )
    expect(call?.errorText).toBe('No node 9:9')
  })

  test("another server's tool keeps its full name", async () => {
    const call = await shownCall(
      atomcodeCall('mcp__files__read', 'completed', [contentText('hello')])
    )
    expect(call?.type).toBe('tool-mcp__files__read')
  })

  test('text that only starts like an OpenPencil tool is not one', () => {
    for (const title of ['mcp__open-pencil__render; ls', 'Run mcp__open-pencil__render'])
      expect(
        isOwnToolCall({ sessionUpdate: 'tool_call', toolCallId: 'ac-2', title, rawInput: {} })
      ).toBe(false)
  })
})
