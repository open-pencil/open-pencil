import type { Page } from '@playwright/test'

import type * as DocumentChatModule from '@/app/ai/chat/document'
import type * as ToolLoopModule from '@/app/ai/transports/tool-loop'

import { pageModule } from '#tests/helpers/runner/browser/handle'

/**
 * Replaces the chat transport with the app's own tool loop, driven by a scripted model, so
 * replies run real tools, edit the document, and save the conversation as in production.
 * Each request creates a frame named `Card` with `render`, then answers "Done"; in Plan mode, which
 * offers `create_spec` and no `render`, it writes a plan spec instead.
 * The text of the latest request is kept in `data-last-model-request` on the root element.
 */
export async function injectToolLoopTransport(page: Page): Promise<void> {
  const toolLoopModule = await pageModule<typeof ToolLoopModule>(
    page,
    '/src/app/ai/transports/tool-loop.ts'
  )
  const documentChatModule = await pageModule<typeof DocumentChatModule>(
    page,
    '/src/app/ai/chat/document.ts'
  )
  await toolLoopModule.evaluate(
    async ({ createToolLoopTransport }, { documentChatModule }) => {
      const api = window.openPencil
      const store = api?.getStore?.()
      if (!api?.setChatTransport || !store) throw new Error('Chat transport override not available')

      const usage = {
        inputTokens: { total: 1, noCache: 1, cacheRead: undefined, cacheWrite: undefined },
        outputTokens: { total: 1, text: 1, reasoning: undefined }
      }
      type PromptMessage = { role: string; content: unknown }
      const textOf = (message: PromptMessage | undefined) =>
        Array.isArray(message?.content)
          ? message.content.map((part: { text?: string }) => part.text ?? '').join('')
          : String(message?.content ?? '')

      let calls = 0
      const model = {
        specificationVersion: 'v4' as const,
        provider: 'scripted',
        modelId: 'scripted',
        supportedUrls: {},
        doGenerate() {
          throw new Error('The scripted model only streams')
        },
        async doStream({
          prompt,
          tools = []
        }: {
          prompt: PromptMessage[]
          tools?: { name: string }[]
        }) {
          const last = prompt.at(-1)
          // Plan mode offers the spec tools and none that edit layers.
          const offered = new Set(tools.map((tool) => tool.name))
          const planning = offered.has('create_spec') && !offered.has('render')
          const answering = last?.role === 'tool'
          if (!answering) {
            const request = prompt.findLast((message) => message.role === 'user')
            document.documentElement.dataset.lastModelRequest = textOf(request)
          }
          const id = `call-${++calls}`
          const chunks = answering
            ? [
                { type: 'stream-start', warnings: [] },
                { type: 'text-start', id },
                { type: 'text-delta', id, delta: 'Done' },
                { type: 'text-end', id },
                { type: 'finish', finishReason: { unified: 'stop', raw: undefined }, usage }
              ]
            : [
                { type: 'stream-start', warnings: [] },
                planning
                  ? {
                      type: 'tool-call',
                      toolCallId: id,
                      toolName: 'create_spec',
                      input: JSON.stringify({ markdown: '# Plan\n\n1. Add a card\n' })
                    }
                  : {
                      type: 'tool-call',
                      toolCallId: id,
                      toolName: 'render',
                      input: JSON.stringify({ jsx: '<Frame name="Card" w={120} h={80} />' })
                    },
                { type: 'finish', finishReason: { unified: 'tool-calls', raw: undefined }, usage }
              ]
          return {
            stream: new ReadableStream({
              start(controller) {
                for (const chunk of chunks) controller.enqueue(chunk)
                controller.close()
              }
            })
          }
        }
      }

      api.setChatTransport(() =>
        createToolLoopTransport({
          store,
          providerID: 'openai',
          model,
          effectiveModelID: 'scripted',
          maxOutputTokens: 1000,
          thinkingLevel: () => 'default',
          planMode: () => documentChatModule.documentChat(store).choices.planMode.value
        })
      )
    },
    { documentChatModule }
  )
}

/** Probe: the text of the latest request the scripted model received, notes for the model included. */
export function lastModelRequest(page: Page): Promise<string | undefined> {
  return page.evaluate(() => document.documentElement.dataset.lastModelRequest)
}
