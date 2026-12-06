import type { Page } from '@playwright/test'

export async function injectMockChatTransport(page: Page): Promise<void> {
  await page.evaluate(() => {
    const setChatTransport = window.openPencil?.setChatTransport
    if (!setChatTransport) throw new Error('Transport override not available')
    let messageCounter = 0
    let flakyFailed = false

    setChatTransport(() => ({
      async sendMessages({
        messages
      }: {
        messages: Array<{
          role: string
          parts: Array<{
            type: string
            text?: string
            state?: string
            approval?: { approved?: boolean }
          }>
        }>
      }) {
        const lastUser = [...messages].reverse().find((message) => message.role === 'user')
        const text = lastUser?.parts?.find((part) => part.type === 'text')?.text ?? ''
        const messageId = `mock-msg-${++messageCounter}`
        const normalized = text.toLowerCase()
        document.documentElement.dataset.lastChatRequest = text
        const tool = normalized.includes('frame') || normalized.includes('rectangle')
        const code = normalized.includes('code block')
        const unsafeMarkdown = normalized.includes('unsafe markdown')
        const table = normalized.includes('markdown table')
        const multipleParts = normalized.includes('multiple parts')
        const reasoning = normalized.includes('reasoning')

        // Asks to call an outside MCP tool, as the built-in agent does, and once the person
        // answered, reports the call's result or its denial.
        if (normalized.includes('outside tool')) {
          const last = messages.at(-1)
          const answered =
            last?.role === 'assistant'
              ? last.parts.find((part) => part.state === 'approval-responded')
              : undefined
          return new ReadableStream({
            start(controller) {
              const toolCallId = 'call-outside'
              controller.enqueue({ type: 'start', messageId })
              if (!answered) {
                controller.enqueue({
                  type: 'tool-input-available',
                  toolCallId,
                  toolName: 'mcp__linear__create_issue',
                  input: { title: 'Pricing page overflows on mobile' },
                  dynamic: true
                })
                controller.enqueue({
                  type: 'tool-approval-request',
                  approvalId: 'approval-outside',
                  toolCallId
                })
                controller.enqueue({ type: 'finish', finishReason: 'tool-calls' })
                controller.close()
                return
              }
              if (answered.approval?.approved) {
                controller.enqueue({
                  type: 'tool-output-available',
                  toolCallId,
                  output: { content: [{ type: 'text', text: 'Created DES-12' }] },
                  dynamic: true
                })
                enqueueText(controller, 'Filed DES-12.')
              } else {
                controller.enqueue({ type: 'tool-output-denied', toolCallId })
                enqueueText(controller, 'I did not file it.')
              }
            }
          })
        }

        if (normalized.includes('expired key')) {
          return new ReadableStream({
            start(controller) {
              controller.enqueue({ type: 'error', errorText: 'API key expired.' })
              controller.close()
            }
          })
        }
        if (normalized.includes('missing agent')) {
          throw new Error('Mock agent unavailable')
        }
        // Fails the first time only, before any reply, as a dropped connection does.
        if (normalized.includes('flaky request') && !flakyFailed) {
          flakyFailed = true
          throw new Error('Mock connection dropped')
        }

        // Streams 40 lines (2 for a short one), waits for a `mock-chat-continue` event on window,
        // then streams 40 more, so a test can scroll while no output arrives.
        if (normalized.includes('paused stream') || normalized.includes('paused short stream')) {
          const beforePause = normalized.includes('short') ? 2 : 40
          return new ReadableStream({
            start(controller) {
              controller.enqueue({ type: 'start', messageId })
              controller.enqueue({ type: 'text-start', id: 'text-1' })
              let line = 0
              const streamLines = (until: number, done: () => void) => {
                const timer = setInterval(() => {
                  controller.enqueue({
                    type: 'text-delta',
                    id: 'text-1',
                    delta: `Line ${line}\n\n`
                  })
                  if (++line < until) return
                  clearInterval(timer)
                  done()
                }, 20)
              }
              streamLines(beforePause, () => {
                window.addEventListener(
                  'mock-chat-continue',
                  () =>
                    streamLines(beforePause + 40, () => {
                      controller.enqueue({ type: 'text-end', id: 'text-1' })
                      controller.enqueue({ type: 'finish', finishReason: 'stop' })
                      controller.close()
                    }),
                  { once: true }
                )
              })
            }
          })
        }

        return new ReadableStream({
          start(controller) {
            controller.enqueue({ type: 'start', messageId })
            if (tool) enqueueToolCall(controller, messageId)
            if (reasoning) enqueueReasoning(controller)
            if (multipleParts) {
              enqueueMultipleTextParts(controller)
              return
            }
            let response = `I'll help you with: "${text}". Here's a mock response.`
            if (tool) response = 'Created a frame called "Card".'
            else if (unsafeMarkdown) {
              response = `[unsafe](javascript:alert(1)) ![embedded](data:image/svg+xml,<svg onload=alert(1)></svg>) ![approved](${window.location.origin}/assets/approved.png) ![unapproved](https://example.com/unapproved.png) ![insecure](http://example.com/insecure.png) [safe](https://openpencil.dev)`
            } else if (table) {
              response = [
                'The button now has these states:',
                '',
                '| State | Look |',
                '| --- | --- |',
                '| Default | Burnt orange `#c2410c` with the soft glow |',
                '| Hover | Brighter `#ea580c` with a bigger glow |',
                '| Disabled | Muted `#374151` with grey text |',
                '',
                '- [x] Variants created',
                '- [ ] Checked in preview',
                '',
                'See [the guide](https://openpencil.dev/guide).'
              ].join('\n')
            } else if (code) response = '```typescript\nconst greeting = "Hello"\n```'
            enqueueText(controller, response)
          }
        })
      },
      async reconnectToStream() {
        return null
      }
    }))

    function enqueueText(controller: ReadableStreamDefaultController, text: string): void {
      controller.enqueue({ type: 'text-start', id: 'text-1' })
      controller.enqueue({ type: 'text-delta', id: 'text-1', delta: text })
      controller.enqueue({ type: 'text-end', id: 'text-1' })
      controller.enqueue({ type: 'finish', finishReason: 'stop' })
      controller.close()
    }

    function enqueueReasoning(controller: ReadableStreamDefaultController): void {
      controller.enqueue({ type: 'reasoning-start', id: 'reasoning-1' })
      controller.enqueue({
        type: 'reasoning-delta',
        id: 'reasoning-1',
        delta: 'Inspecting the referenced layout.'
      })
      controller.enqueue({ type: 'reasoning-end', id: 'reasoning-1' })
    }

    function enqueueMultipleTextParts(controller: ReadableStreamDefaultController): void {
      for (const [id, delta] of [
        ['text-a', 'First'],
        ['text-b', 'Second']
      ]) {
        controller.enqueue({ type: 'text-start', id })
        controller.enqueue({ type: 'text-delta', id, delta })
        controller.enqueue({ type: 'text-end', id })
      }
      controller.enqueue({ type: 'finish', finishReason: 'stop' })
      controller.close()
    }

    function enqueueToolCall(controller: ReadableStreamDefaultController, messageId: string): void {
      const toolCallId = `call-${messageId}`
      controller.enqueue({ type: 'tool-input-start', toolCallId, toolName: 'create_shape' })
      controller.enqueue({
        type: 'tool-input-delta',
        toolCallId,
        inputTextDelta: '{"type":"FRAME","x":100,"y":100,"width":200,"height":150,"name":"Card"}'
      })
      controller.enqueue({
        type: 'tool-input-available',
        toolCallId,
        toolName: 'create_shape',
        input: { type: 'FRAME', x: 100, y: 100, width: 200, height: 150, name: 'Card' }
      })
      controller.enqueue({
        type: 'tool-output-available',
        toolCallId,
        toolName: 'create_shape',
        output: { id: '0:99', type: 'FRAME', name: 'Card' }
      })
    }
  })
}
