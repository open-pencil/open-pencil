import { expect, test } from 'bun:test'

import type { UIMessage } from 'ai'

import { requestMessages, resumableTransport } from '@/app/ai/chat/history/continuation'

test('continuation omits unfinished tool calls without altering the saved transcript', async () => {
  const messages: UIMessage[] = [
    {
      id: 'partial',
      role: 'assistant',
      parts: [
        { type: 'text', text: 'Working on it' },
        { type: 'tool-edit', toolCallId: 'pending', state: 'input-available', input: {} },
        {
          type: 'tool-read',
          toolCallId: 'finished',
          state: 'output-available',
          input: {},
          output: {}
        }
      ]
    }
  ]
  let sent: UIMessage[] = []
  const transport = resumableTransport({
    reconnectToStream: async () => null,
    sendMessages: async (options) => {
      sent = options.messages
      return new ReadableStream({
        start(controller) {
          controller.close()
        }
      })
    }
  })
  await transport.sendMessages({
    chatId: 'chat',
    trigger: 'submit-message',
    messageId: undefined,
    messages,
    abortSignal: undefined
  })
  expect(sent[0]?.parts).toHaveLength(2)
  expect(messages[0]?.parts).toHaveLength(3)
  expect(
    sent[0]?.parts.some((part) => 'toolCallId' in part && part.toolCallId === 'finished')
  ).toBe(true)
})

test('an answered tool call goes with the request, and one still waiting does not', () => {
  const sent = requestMessages([
    {
      id: 'reply',
      role: 'assistant',
      parts: [
        {
          type: 'dynamic-tool',
          toolName: 'mcp__linear__search',
          toolCallId: 'answered',
          state: 'approval-responded',
          input: {},
          approval: { id: 'a', approved: true }
        },
        {
          type: 'dynamic-tool',
          toolName: 'mcp__linear__search',
          toolCallId: 'waiting',
          state: 'approval-requested',
          input: {},
          approval: { id: 'b' }
        }
      ]
    }
  ])
  expect(sent[0]?.parts.map((part) => ('toolCallId' in part ? part.toolCallId : null))).toEqual([
    'answered'
  ])
})

test('a call answered in an earlier reply stays out, as the message after it passed it over', () => {
  const answered = {
    id: 'reply',
    role: 'assistant' as const,
    parts: [
      { type: 'text' as const, text: 'Searching' },
      {
        type: 'dynamic-tool' as const,
        toolName: 'mcp__linear__search',
        toolCallId: 'answered',
        state: 'approval-responded' as const,
        input: {},
        approval: { id: 'a', approved: true }
      }
    ]
  }
  const sent = requestMessages([
    answered,
    { id: 'next', role: 'user', parts: [{ type: 'text', text: 'Never mind' }] }
  ])
  expect(sent[0]?.parts.map((part) => part.type)).toEqual(['text'])
})
