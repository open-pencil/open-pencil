import 'fake-indexeddb/auto'
import { expect, test } from 'bun:test'

import { dynamicTool, jsonSchema, readUIMessageStream, simulateReadableStream } from 'ai'
import type { ToolSet, UIMessage } from 'ai'
import { MockLanguageModelV4 } from 'ai/test'
import { ref } from 'vue'

import { expectDefined } from '@open-pencil/test-support/assert'

import { currentRun } from '@/app/ai/reply/run'
import { createToolLoopTransport } from '@/app/ai/transports/tool-loop'
import { createEditorStore } from '@/app/editor/session/create'
import { createMCPToolSource } from '@/app/integrations/mcp/tools'

import { replyModel } from '#tests/helpers/chat/models'
import { MOCK_USAGE } from '#tests/helpers/chat/usage'
import { fakeMCPConnector, mcpConnection } from '#tests/helpers/mcp/tools'

/**
 * Asks the model's call `toolCallId` of an outside tool, lets `between` run while it waits, then
 * allows it and sends the reply on, as the chat does. Returns the call's part after the answer
 * and the model, which saw both requests.
 */
async function allowOutsideCall(
  toolCallId: string,
  externalTools: (signal?: AbortSignal) => Promise<ToolSet>,
  between: () => void = () => undefined
) {
  const store = createEditorStore()
  const model = new MockLanguageModelV4({
    doStream: async ({ prompt }) => {
      if (prompt.some((message) => message.role === 'tool'))
        return replyModel().doStream({ prompt })
      return {
        stream: simulateReadableStream({
          initialDelayInMs: null,
          chunkDelayInMs: null,
          chunks: [
            {
              type: 'tool-call',
              toolCallId,
              toolName: 'mcp__linear__search',
              input: '{"query":"bug"}'
            },
            {
              type: 'finish',
              finishReason: { unified: 'tool-calls', raw: undefined },
              usage: MOCK_USAGE
            }
          ]
        })
      }
    }
  })
  try {
    const transport = createToolLoopTransport({
      store,
      providerID: 'openai',
      model,
      effectiveModelID: 'test',
      maxOutputTokens: 100,
      thinkingLevel: () => 'default',
      externalTools
    })
    const request: UIMessage = { id: 'user', role: 'user', parts: [{ type: 'text', text: 'Find' }] }
    async function reply(messages: UIMessage[], continuing?: UIMessage): Promise<UIMessage> {
      const stream = await transport.sendMessages({
        trigger: 'submit-message',
        chatId: 'approval',
        messageId: undefined,
        messages,
        abortSignal: undefined
      })
      let last: UIMessage | undefined
      for await (const message of readUIMessageStream({ stream, message: continuing })) {
        last = message
      }
      return expectDefined(last)
    }
    const asked = await reply([request])
    between()
    const answered: UIMessage = {
      ...asked,
      parts: asked.parts.map((part) =>
        part.type === 'dynamic-tool' && part.state === 'approval-requested'
          ? {
              ...part,
              state: 'approval-responded',
              approval: { id: part.approval.id, approved: true }
            }
          : part
      )
    }
    // Chat keeps its messages in a deep `ref`, so the answered call reaches the agent as a proxy.
    const finished = await reply(ref([request, answered]).value, answered)
    return { call: finished.parts.find((part) => part.type === 'dynamic-tool'), model }
  } finally {
    store.dispose()
  }
}

test('an outside tool runs once the person allows it, in the reply sent after the answer', async () => {
  const inputs: unknown[] = []
  const search = dynamicTool({
    description: 'Search issues',
    inputSchema: jsonSchema({ type: 'object', properties: { query: { type: 'string' } } }),
    needsApproval: true,
    execute: async (input) => {
      inputs.push(input)
      return { content: [{ type: 'text', text: 'Found 2' }] }
    }
  })
  const { call, model } = await allowOutsideCall(
    'call-1',
    async () => ({ mcp__linear__search: search }),
    // Nothing runs before the answer.
    () => expect(inputs).toEqual([])
  )
  expect(inputs).toEqual([{ query: 'bug' }])
  expect(call?.state).toBe('output-available')
  expect(model.doStreamCalls[0]?.tools?.map((tool) => tool.name)).toContain('mcp__linear__search')
  expect(JSON.stringify(model.doStreamCalls[1]?.prompt)).toContain('Found 2')
})

test('an allowed MCP call runs on the connection the person was asked about', async () => {
  const fake = fakeMCPConnector()
  const source = createMCPToolSource(() => [mcpConnection('linear')], fake.connect)
  const { call } = await allowOutsideCall('kept', (signal) => source.tools(signal))
  expect(call?.state).toBe('output-available')
  expect(fake.calls.map((made) => made.url)).toEqual(['https://linear.example/mcp'])
})

test('an allowed MCP call is refused once its connection changed, though the agent asks again', async () => {
  const fake = fakeMCPConnector()
  let connections = [mcpConnection('linear')]
  const source = createMCPToolSource(() => connections, fake.connect)
  const { call } = await allowOutsideCall(
    'moved',
    (signal) => source.tools(signal),
    () => {
      connections = [mcpConnection('linear', 'https://elsewhere.example/mcp')]
    }
  )
  expect(call?.state).toBe('output-error')
  // The person and the model read why, not a provider failure.
  expect(call?.state === 'output-error' && call.errorText).toContain('cannot confirm')
  expect(fake.calls).toEqual([])
})

test('an MCP call asked before OpenPencil restarted is refused, as nothing says what was shown', async () => {
  const fake = fakeMCPConnector()
  const source = createMCPToolSource(() => [mcpConnection('linear')], fake.connect)
  // The call was asked by an earlier run of the app, which kept no record of it.
  const earlier = dynamicTool({
    description: 'Search issues',
    inputSchema: jsonSchema({ type: 'object' }),
    needsApproval: true,
    execute: async () => ({ content: [] })
  })
  let restarted = false
  const { call } = await allowOutsideCall(
    'restarted',
    async (signal) => (restarted ? source.tools(signal) : { mcp__linear__search: earlier }),
    () => {
      restarted = true
    }
  )
  expect(call?.state).toBe('output-error')
  expect(fake.calls).toEqual([])
})

test('an allowed MCP call whose connection was turned off is not sent and says why', async () => {
  const fake = fakeMCPConnector()
  let connections = [mcpConnection('linear')]
  const source = createMCPToolSource(() => connections, fake.connect)
  const { call, model } = await allowOutsideCall(
    'turned-off',
    (signal) => source.tools(signal),
    () => {
      connections = []
    }
  )
  expect(call?.state).toBe('output-error')
  expect(call?.state === 'output-error' && call.errorText).toContain('no longer available')
  expect(fake.calls).toEqual([])
  // The model reads the outcome and is not offered the tool again.
  expect(JSON.stringify(model.doStreamCalls[1]?.prompt)).toContain('no longer available')
  expect(model.doStreamCalls[1]?.tools?.map((tool) => tool.name)).not.toContain(
    'mcp__linear__search'
  )
})

test('a call with malformed input tells the model why, and the reply goes on', async () => {
  const store = createEditorStore()
  const activeAfterError: boolean[] = []
  const model = new MockLanguageModelV4({
    doStream: async ({ prompt }) => {
      if (prompt.some((message) => message.role === 'tool')) {
        // The model reads the error and carries on, so the reply must still be running.
        activeAfterError.push(currentRun(store).active)
        return replyModel().doStream({ prompt })
      }
      return {
        stream: simulateReadableStream({
          initialDelayInMs: null,
          chunkDelayInMs: null,
          chunks: [
            {
              type: 'tool-call',
              toolCallId: 'broken',
              toolName: 'mcp__linear__search',
              input: '{"query":'
            },
            {
              type: 'finish',
              finishReason: { unified: 'tool-calls', raw: undefined },
              usage: MOCK_USAGE
            }
          ]
        })
      }
    }
  })
  const search = dynamicTool({
    description: 'Search issues',
    inputSchema: jsonSchema({ type: 'object', properties: { query: { type: 'string' } } }),
    execute: async () => ({ content: [] })
  })
  try {
    const transport = createToolLoopTransport({
      store,
      providerID: 'openai',
      model,
      effectiveModelID: 'test',
      maxOutputTokens: 100,
      thinkingLevel: () => 'default',
      externalTools: async () => ({ mcp__linear__search: search })
    })
    const stream = await transport.sendMessages({
      trigger: 'submit-message',
      chatId: 'malformed',
      messageId: undefined,
      messages: [{ id: 'user', role: 'user', parts: [{ type: 'text', text: 'Find' }] }],
      abortSignal: undefined
    })
    let last: UIMessage | undefined
    for await (const message of readUIMessageStream({ stream })) last = message
    const call = expectDefined(last).parts.find((part) => part.type === 'dynamic-tool')
    expect(call?.state).toBe('output-error')
    expect(call?.state === 'output-error' && call.errorText).not.toBe(
      'The provider rejected the request.'
    )
    expect(activeAfterError).toEqual([true])
  } finally {
    store.dispose()
  }
})
