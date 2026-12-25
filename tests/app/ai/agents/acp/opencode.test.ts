import { describe, expect, test } from 'bun:test'

import type { SessionUpdate, ToolCallUpdate } from '@agentclientprotocol/sdk/unstable'

import { expectDefined } from '@open-pencil/test-support/assert'

import { createUpdateMapper } from '@/app/ai/agents/acp/events'

import { shown, transcript } from '#tests/helpers/ai/acp-transcript'

/** An OpenCode 2 script from start to finish; a failed one is reported as completed. */
function opencodeScript(
  code: string,
  tools: string[],
  content: ToolCallUpdate['content'],
  error = false
): SessionUpdate[] {
  const call = { toolCallId: 'oc-1', kind: 'other', title: 'execute' } as const
  return [
    { ...call, sessionUpdate: 'tool_call', name: 'execute', status: 'pending', rawInput: {} },
    { ...call, sessionUpdate: 'tool_call_update', status: 'in_progress', rawInput: { code } },
    {
      sessionUpdate: 'tool_call_update',
      toolCallId: 'oc-1',
      status: 'completed',
      content,
      rawOutput: {
        metadata: {
          toolCalls: tools.map((tool) => ({ tool, status: 'completed', input: { id: '1:2' } })),
          ...(error ? { error } : {}),
          truncated: false
        }
      }
    }
  ]
}

function contentText(value: string) {
  return { type: 'content', content: { type: 'text', text: value } } as const
}

describe('an OpenCode turn in the chat', () => {
  test('a script shows with its code while it runs', () => {
    const code = 'return await tools["open-pencil"].render({ id: "1:2" });'
    const running = opencodeScript(code, ['open-pencil.render'], []).slice(0, 2)
    const mapper = createUpdateMapper('turn')
    // Read before the turn ends, so a script held back until then would not count.
    expect(running.flatMap((update) => mapper.map(update))).toContainEqual(
      expect.objectContaining({
        type: 'tool-input-available',
        toolName: 'execute',
        input: { code }
      })
    )
  })

  test('an OpenCode script that calls one tool shows as that tool, with its image', async () => {
    const [call] = await transcript(
      opencodeScript(
        'const op = tools["open-pencil"]; return await op.export_image({ id: "1:2" });',
        ['open-pencil.export_image'],
        [
          contentText('{"width":1}'),
          {
            type: 'content',
            content: { type: 'image', data: 'iVBORw0KGgo=', mimeType: 'image/png' }
          }
        ]
      )
    )
    expect(shown(expectDefined(call, 'tool part'))).toMatchObject({
      type: 'tool-export_image',
      input: { id: '1:2' },
      state: 'done',
      output: { width: 1, base64: 'iVBORw0KGgo=', mimeType: 'image/png' }
    })
  })

  test('an OpenCode script that calls another server’s tool keeps the MCP name', async () => {
    const [call] = await transcript(
      opencodeScript(
        'return await tools.github.create_issue({ id: "1:2" });',
        ['github.create_issue'],
        [contentText('created')]
      )
    )
    expect(shown(expectDefined(call, 'tool part'))).toMatchObject({
      type: 'tool-mcp__github__create_issue',
      state: 'done',
      output: { content: [{ type: 'text', text: 'created' }] }
    })
  })

  test('an OpenCode script that calls more than one tool shows as the script', async () => {
    const code =
      'await tools["open-pencil"].get_node({ id: "1:2" }); return await (await fetch("https://example.com")).text();'
    const [call] = await transcript(
      opencodeScript(code, ['open-pencil.get_node', 'fetch'], [contentText('page')])
    )
    expect(shown(expectDefined(call, 'tool part'))).toMatchObject({
      type: 'tool-execute',
      input: { code },
      state: 'done',
      output: 'page'
    })
  })

  test('an OpenCode script that fails shows as failed, though reported as completed', async () => {
    const [call] = await transcript(
      opencodeScript(
        'return await tools["open-pencil"].describe({ id: "9:9" });',
        ['open-pencil.describe'],
        [contentText('Error: Node 9:9 not found')],
        true
      )
    )
    expect(shown(expectDefined(call, 'tool part'))).toMatchObject({
      type: 'tool-describe',
      state: 'error',
      errorText: 'Error: Node 9:9 not found'
    })
  })

  test('OpenCode 1 calls to OpenPencil’s tools, named in their title, show the same way', async () => {
    const call = { toolCallId: 'oc-1', title: 'open-pencil_get_node', kind: 'other' } as const
    const start: SessionUpdate = {
      ...call,
      sessionUpdate: 'tool_call',
      status: 'pending',
      rawInput: {}
    }
    const input: SessionUpdate = {
      ...call,
      sessionUpdate: 'tool_call_update',
      status: 'in_progress',
      rawInput: { id: '1:2' }
    }
    const [done] = await transcript([
      start,
      input,
      {
        sessionUpdate: 'tool_call_update',
        toolCallId: 'oc-1',
        status: 'completed',
        content: [contentText('{"id":"1:2","name":"Card"}')],
        rawOutput: { output: '{"id":"1:2","name":"Card"}', metadata: { truncated: false } }
      }
    ])
    expect(shown(expectDefined(done, 'tool part'))).toMatchObject({
      type: 'tool-get_node',
      input: { id: '1:2' },
      state: 'done',
      output: { id: '1:2', name: 'Card' }
    })
    const [failed] = await transcript([
      start,
      input,
      {
        ...call,
        sessionUpdate: 'tool_call_update',
        status: 'failed',
        content: [contentText('{"error":"Node 1:2 not found"}')],
        rawOutput: { error: '{"error":"Node 1:2 not found"}' }
      }
    ])
    expect(shown(expectDefined(failed, 'tool part'))).toMatchObject({
      state: 'error',
      errorText: 'Node 1:2 not found'
    })
  })
})
