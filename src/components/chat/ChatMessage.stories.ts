import type { UIMessage } from 'ai'
import { expect, waitFor, within } from 'storybook/test'

import preview from '#storybook/preview'

import ChatMessage from './ChatMessage.vue'

const userMessage: UIMessage = {
  id: 'user-message',
  role: 'user',
  parts: [{ type: 'text', text: 'Rename these cells using the selected layer.' }]
}

const assistantMessage: UIMessage = {
  id: 'assistant-message',
  role: 'assistant',
  parts: [
    {
      type: 'text',
      text: 'Done. Names now follow `Cell_R{row}C{col}`, from `Row_1` through `Row_4`.'
    }
  ]
}

const reasoningMessage: UIMessage = {
  id: 'reasoning-message',
  role: 'assistant',
  parts: [
    { type: 'reasoning', text: 'Inspecting the selected hierarchy.', state: 'done' },
    { type: 'text', text: 'The hierarchy is consistent.' }
  ]
}

/** A reply stopped mid-call, as the chat settles it: nothing reads as running any more. */
const stoppedMessage: UIMessage = {
  id: 'stopped-message',
  role: 'assistant',
  metadata: { stopped: true },
  parts: [
    { type: 'reasoning', text: 'Laying out a month grid.', state: 'done' },
    {
      type: 'tool-render',
      toolCallId: 'stopped-call',
      state: 'output-error',
      input: { jsx: '<Frame name="Calendar" />' },
      errorText: 'The reply ended before this call finished. It did not change the document.'
    }
  ]
}

/** A reply with one of its two edits undone, by Undo in the editor or the chat's Revert. */
const partlyUndoneMessage: UIMessage = {
  id: 'partly-undone-message',
  role: 'assistant',
  metadata: {
    undo: {
      edits: [
        { tool: 'update_node', toolCallId: 'resize' },
        { tool: 'update_node', toolCallId: 'fade' }
      ],
      undone: ['fade']
    }
  },
  parts: [
    {
      type: 'tool-update_node',
      toolCallId: 'resize',
      state: 'output-available',
      input: { id: '0:1', width: 200, height: 60 },
      output: { id: '0:1' }
    },
    {
      type: 'tool-update_node',
      toolCallId: 'fade',
      state: 'output-available',
      input: { id: '0:1', value: 0.5 },
      output: { id: '0:1' }
    },
    { type: 'text', text: 'Widened the card and faded it.' }
  ]
}

type ChatMessageStoryArgs = {
  message: UIMessage
  streaming?: boolean
  canRegenerate?: boolean
}

/**
 * The usage parts on the one line a reply's corner shows; parts that do not fit wrap below it. The
 * reply's text renders inside a Suspense after the first paint, and the line is measured beside it.
 */
async function shownUsage(canvas: HTMLElement): Promise<string[]> {
  await waitFor(() => expect(canvas.querySelector('[data-markdown-mode]')).not.toBeNull())
  const usage = canvas.querySelector('[data-slot="chat-reply-usage"]')
  if (!(usage instanceof HTMLElement)) throw new Error('No usage in the reply')
  const { bottom } = usage.getBoundingClientRect()
  return [...usage.querySelectorAll('[data-slot="chat-reply-usage-part"]')]
    .filter((part) => part.getBoundingClientRect().bottom <= bottom)
    .map((part) => part.textContent.trim())
}

const meta = preview.type<{ args: ChatMessageStoryArgs }>().meta({
  title: 'App/Chat/Message',
  component: ChatMessage,
  parameters: { layout: 'centered' },
  render: (args) => ({
    components: { ChatMessage },
    setup: () => ({ args }),
    template:
      '<div class="w-96 rounded-xl bg-panel p-4 text-surface"><ChatMessage v-bind="args" /></div>'
  })
})

export const User = meta.story({ args: { message: userMessage } })
export const Assistant = meta.story({ args: { message: assistantMessage } })
export const Reasoning = meta.story({ args: { message: reasoningMessage } })
export const Streaming = meta.story({ args: { message: assistantMessage, streaming: true } })

export const Stopped = meta.story({
  args: { message: stoppedMessage },
  play: async ({ canvasElement }) => {
    await expect(canvasElement.querySelector('[data-slot="chat-turn-stopped"]')).toBeVisible()
    // The stopped reply's reasoning no longer reads as running.
    await expect(
      canvasElement.querySelector('[data-slot="chat-reasoning-trigger"]')
    ).not.toHaveAttribute('data-streaming')
  }
})

export const PartlyUndone = meta.story({
  args: { message: partlyUndoneMessage },
  play: async ({ canvasElement }) => {
    await expect(canvasElement.querySelector('[data-slot="chat-turn-undone"]')).toBeVisible()
    const undone = canvasElement.querySelectorAll(
      '[data-slot="chat-tool-call"][data-undone="true"]'
    )
    await expect(undone).toHaveLength(1)
  }
})

/** A finished reply with the tokens it used, which the default setting shows on hover. */
export const WithUsage = meta.story({
  args: {
    message: {
      id: 'usage-message',
      role: 'assistant',
      parts: [
        {
          type: 'text',
          text: 'I added two more rectangles, green and magenta, each 160×120 with 8px corners. They sit in a second row under the first pair, and I zoomed the view to show all four rectangles.'
        }
      ],
      metadata: {
        usage: {
          contextTokens: 29_300,
          inputTokens: 28_700,
          outputTokens: 609,
          cacheReadTokens: null
        }
      }
    },
    canRegenerate: true
  },
  play: async ({ canvasElement }) => {
    await expect(await shownUsage(canvasElement)).toEqual(['28.7K in · 609 out'])
  }
})

/** A reply whose usage has cached tokens too, the longest usage a reply shows. */
const cachedUsageMessage: UIMessage = {
  id: 'cached-usage-message',
  role: 'assistant',
  parts: [
    {
      type: 'text',
      text: 'The right column moved left from x=705 to x=619, because the old horizontal gap was 126px against 40px vertically. I also zoomed the view to fit the grid.'
    }
  ],
  metadata: {
    usage: {
      contextTokens: 88_000,
      inputTokens: 88_000,
      outputTokens: 883,
      cacheReadTokens: 87_100
    }
  }
}

/** A chat as narrow as `width`, a literal width class. */
const narrowChat = (width: string) => (args: ChatMessageStoryArgs) => ({
  components: { ChatMessage },
  setup: () => ({ args }),
  template: `<div class="${width} rounded-xl bg-panel p-4 text-surface"><ChatMessage v-bind="args" /></div>`
})

/** In a narrow chat the usage still fits whole before the copy button, over less of the line. */
export const WithCachedUsageInNarrowChat = meta.story({
  args: { message: cachedUsageMessage, canRegenerate: true },
  render: narrowChat('w-64'),
  play: async ({ canvasElement }) => {
    await expect(await shownUsage(canvasElement)).toEqual(['88K in · 883 out', '· 87.1K cached'])
  }
})

/** Narrower still, the usage drops its cached tokens whole rather than cutting a number short. */
export const WithCachedUsageInNarrowerChat = meta.story({
  args: { message: cachedUsageMessage, canRegenerate: true },
  render: narrowChat('w-48'),
  play: async ({ canvasElement }) => {
    await expect(await shownUsage(canvasElement)).toEqual(['88K in · 883 out'])
  }
})

/** A reply of two texts around an edit: one copy button, in the last text's corner, copies both. */
export const TextsAroundAnEdit = meta.story({
  args: {
    message: {
      id: 'texts-message',
      role: 'assistant',
      parts: [
        { type: 'text', text: 'I will widen the card so its title fits on one line.' },
        {
          type: 'tool-update_node',
          toolCallId: 'widen',
          state: 'output-available',
          input: { id: '0:1', width: 320 },
          output: { id: '0:1' }
        },
        { type: 'text', text: 'The card is 320px wide now, and the title fits on one line.' }
      ]
    }
  },
  play: async ({ canvasElement }) => {
    await waitFor(() => expect(canvasElement.querySelector('[data-markdown-mode]')).not.toBeNull())
    const bubbles = canvasElement.querySelectorAll('[data-test-id="chat-text-bubble"]')
    await expect(bubbles).toHaveLength(2)
    const [first, last] = [...bubbles].map((bubble) => {
      if (!(bubble instanceof HTMLElement)) throw new Error('A text bubble is not an element')
      return within(bubble)
    })
    await expect(first.queryByRole('button', { name: 'Copy response' })).toBeNull()
    await expect(last.getByRole('button', { name: 'Copy response' })).toBeInTheDocument()
  }
})

/**
 * Whether the copy button's box meets a line of the reply's text, which the button would cover
 * on hover. The button is laid out at rest, only hidden.
 */
async function copyCoversText(canvas: HTMLElement): Promise<boolean> {
  await waitFor(() => expect(canvas.querySelector('[data-markdown-mode]')).not.toBeNull())
  const button = within(canvas).getByRole('button', { name: 'Copy response' })
  const copy = button.getBoundingClientRect()
  const bubble = button.closest('[data-test-id="chat-text-bubble"]')
  if (!bubble) throw new Error('The copy button is in no text bubble')
  const walker = document.createTreeWalker(bubble, NodeFilter.SHOW_TEXT)
  const range = document.createRange()
  for (let node = walker.nextNode(); node; node = walker.nextNode()) {
    if (button.contains(node) || !node.textContent?.trim()) continue
    range.selectNodeContents(node)
    for (const line of range.getClientRects()) {
      const apart =
        line.right <= copy.left ||
        line.left >= copy.right ||
        line.bottom <= copy.top ||
        line.top >= copy.bottom
      if (!apart) return true
    }
  }
  return false
}

/** A reply whose text ends as `text` does, in a chat as narrow as a side panel. */
const endingStory = (id: string, text: string) => ({
  args: { message: { id, role: 'assistant', parts: [{ type: 'text', text }] } satisfies UIMessage },
  render: narrowChat('w-72'),
  play: async ({ canvasElement }: { canvasElement: HTMLElement }) => {
    await expect(await copyCoversText(canvasElement)).toBe(false)
  }
})

/** The copy button keeps clear of a reply's last words, however the reply ends. */
export const EndsInOneWord = meta.story(endingStory('one-word', 'Done.'))
export const EndsInFullLine = meta.story(
  endingStory('full-line', 'The card is 320px wide now, and its title fits on one line at last.')
)
export const EndsInList = meta.story(
  endingStory(
    'list',
    'I changed three things:\n\n- Widened the card to 320px\n- Set the title to 20px\n- Raised the gap between the title and the body to 24px'
  )
)
export const EndsInHeading = meta.story(
  endingStory('heading', 'All set.\n\n## Next steps for the card')
)
export const EndsInCode = meta.story(
  endingStory(
    'code',
    'Here is the card:\n\n```ts\nconst card = { width: 320, gap: 24, title: 20, radius: 12, padding: 24 }\n```'
  )
)
