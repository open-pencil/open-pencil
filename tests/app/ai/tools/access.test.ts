import 'fake-indexeddb/auto'
import { expect, test } from 'bun:test'

import { simulateReadableStream, type UIMessage } from 'ai'
import { MockLanguageModelV4 } from 'ai/test'

import { aiToolOverrides } from '@/app/ai/tools/preferences'
import { createToolLoopTransport } from '@/app/ai/transports/tool-loop'
import { createEditorStore } from '@/app/editor/session/create'

import { MOCK_USAGE } from '#tests/helpers/chat/usage'

test('a reused AI transport refreshes actual request tools for each message', async () => {
  const previous = aiToolOverrides.value
  const store = createEditorStore()
  const model = new MockLanguageModelV4({
    doStream: async () => ({
      stream: simulateReadableStream({
        initialDelayInMs: null,
        chunkDelayInMs: null,
        chunks: [
          { type: 'text-start', id: 'reply' },
          { type: 'text-delta', id: 'reply', delta: 'Done' },
          { type: 'text-end', id: 'reply' },
          {
            type: 'finish',
            finishReason: { unified: 'stop', raw: undefined },
            usage: MOCK_USAGE
          }
        ]
      })
    })
  })
  try {
    aiToolOverrides.value = {}
    const transport = createToolLoopTransport({
      store,
      providerID: 'openai',
      model,
      effectiveModelID: 'test',
      maxOutputTokens: 100,
      thinkingLevel: () => 'default'
    })
    async function send(history: UIMessage[] = []) {
      const stream = await transport.sendMessages({
        trigger: 'submit-message',
        chatId: 'tool-access',
        messageId: undefined,
        messages: [
          ...history,
          { id: 'user', role: 'user', parts: [{ type: 'text', text: 'Hello' }] }
        ],
        abortSignal: undefined
      })
      const reader = stream.getReader()
      try {
        while (true) {
          const next = await reader.read()
          if (next.done) break
          expect(next.value.type).not.toBe('error')
        }
      } finally {
        reader.releaseLock()
      }
      return model.doStreamCalls.at(-1)?.tools?.map((tool) => tool.name) ?? []
    }
    const first = await send()
    expect(first).not.toContain('convert_to_components')
    // Off until the person turns it on, since each picture spends the plan's image limits.
    expect(first).not.toContain('generate_image_with_chatgpt')
    aiToolOverrides.value = {
      convert_to_components: true,
      list_components: false,
      generate_image_with_chatgpt: true
    }
    const updated = await send()
    expect(updated).toContain('convert_to_components')
    expect(updated).toContain('generate_image_with_chatgpt')
    expect(updated).not.toContain('list_components')
    expect(model.doStreamCalls).toHaveLength(2)
    // History remains valid even if an extended tool is now disabled.
    const next = await send([
      {
        id: 'previous-result',
        role: 'assistant',
        parts: [
          {
            type: 'tool-get_current_page',
            toolCallId: 'previous-call',
            state: 'output-available',
            input: {},
            output: { id: 'page', name: 'Page 1' }
          }
        ]
      }
    ])
    expect(next).not.toContain('get_current_page')
    expect(model.doStreamCalls).toHaveLength(3)
  } finally {
    aiToolOverrides.value = previous
    store.dispose()
  }
})
