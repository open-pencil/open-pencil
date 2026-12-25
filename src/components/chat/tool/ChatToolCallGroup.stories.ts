import { toUint8Array } from 'js-base64'
import { expect, userEvent, waitFor, within } from 'storybook/test'
import { provide, ref } from 'vue'

import type { ToolCallPart } from '@/app/ai/chat/tool-calls/display'
import { setToolChange } from '@/app/ai/tools/changes/store'
import type { ToolChange } from '@/app/ai/tools/changes/types'

import preview from '#storybook/preview'

import ChatToolCallGroup from './ChatToolCallGroup.vue'
import { CHAT_TOOL_APPROVAL } from './context'

const PREVIEW_PNG =
  'iVBORw0KGgoAAAANSUhEUgAAAGAAAAA4CAYAAAACRf2iAAAAgElEQVR42u3boQ0AIAxE0e5Kwv4VCBRMQCqbkCf+Avf0Ra591FcYAQAAAQAgAAAEAIAAAKgaM/UIAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAActIDIAAABACAAAAQgH+7S7Yd8vOtmqgAAAAASUVORK5CYII='

const JSX = `<Frame name="Pricing" w={1200} flex="col" gap={32} p={64} bg="#FFFFFF">
  <Text size={40} weight="bold">Simple pricing</Text>
  <Frame flex="row" gap={24}>
    <Frame name="Starter" w="fill" p={24} rounded={16} bg="#F1F5F9" />
  </Frame>
</Frame>`

/** A grey placeholder, then the sunset photo that filled it, as the change review renders them. */
const PLACEHOLDER_PNG =
  'iVBORw0KGgoAAAANSUhEUgAAAGAAAAA4CAIAAACNJ2r1AAAAaklEQVR42u3QMQ0AMAgAMJQQdHDMv6w5QAA0qYJGZjEIBYIECRIkSNC5oO53iiBBggQJEiRIkCBBggQJEiRIkCBBggQJEiRIkCBBggQJEiRIkCBBggQJEiRIkCBBgvYHIUiQIEGCBAla7gMiyb+m5pqCLgAAAABJRU5ErkJggg=='
const PHOTO_PNG =
  'iVBORw0KGgoAAAANSUhEUgAAAGAAAAA4CAIAAACNJ2r1AAABT0lEQVR42u3Q7yqDcQDF8V3J8sILF+Fq/A2zzWZrm80WIkLEBRGJRCSyFpGItHuY+tXzYmmc53l+z79z6nsB53xS6fSQGlBKBAISkIAEJCAB0QF1D8eogoG+D8apgoG+9ieogoE+9yapgoE+dqeogoHed6apgoHetmeogoFet2apgoFeNueogoGeNzJUwUBP6/NUwUCdtSxVMFB7NUcVDPS4kqcKBnpoLVAFA903C1TBQCPDo3eNIk9ugEy39cVkZ266B/rpplZKas5HT0Cm62o5SfW98wHIdFWpxL1ff/kGZLosV+PYgEc+A5kuSrW49OcXK0Cm8+JSlPvnC4tAprNCPWpB+60DOZ3mG+HmbnZwQE4nueUg87g2BCCn42zTXn6NDBOor6NMy0uWVkUIKJoJSEACEpCABCQgAQlIQAIKBEgJSEACEpCABCSghNcD3ZKEKGL3ZfoAAAAASUVORK5CYII='
const PHOTO_HIGHLIGHT_PNG =
  'iVBORw0KGgoAAAANSUhEUgAAAGAAAAA4CAIAAACNJ2r1AAABNUlEQVR42u3QWU4CURSEYdbgAjpsgaknekBRQNfHAhVQnFBQ8NmQa/qBGOB039tTVfIvoOprWFaTHalBAgIRiEAEIhCB4IB+7lpQiYF2ty2oxEDbSRsqAukG+h53oBIDfY06UImBNqMuVGKg9U0PKjnQdQ8qMdDn0IZKDPQxtKESA62uHKjEQO+XDlQpgFyoxEBvAxcqMdBr7EElBppeWC+Rh1MaINVz5Nc7dTM90N4o9Ota8jETkGoZ9OvUwTsNQKqnIKh6//7SBqR67AdV7MgjzUCqhR9WpZNfjAD9MXlhmTvzhUEg1dyLypZov3GgpJkbFVu62fkBJT04cZ5lXFsAUNK9E5tL18gigQ697EGWDK0qEVA5IxCBCEQgAhGIQAQiEIEIlAsQIxCBCEQgAhGIQDXvF3N4g5W8seV9AAAAAElFTkSuQmCC'

function png(base64: string): Blob {
  return new Blob([new Uint8Array(toUint8Array(base64))], { type: 'image/png' })
}

function part(fields: Record<string, unknown>): ToolCallPart {
  return { state: 'input-available', input: {}, ...fields } as ToolCallPart
}

const rendered = part({
  type: 'tool-render',
  toolCallId: 'render',
  state: 'output-available',
  input: { jsx: JSX },
  output: { id: '12:4', name: 'Pricing', children: 3 }
})

const streaming = part({
  type: 'tool-render',
  toolCallId: 'render-streaming',
  state: 'input-streaming',
  input: { jsx: JSX.slice(0, 140) }
})

const exported = part({
  type: 'tool-export_image',
  toolCallId: 'export',
  state: 'output-available',
  input: { ids: ['12:4'], maxEdge: 640 },
  output: { base64: PREVIEW_PNG, mimeType: 'image/png', width: 96, height: 56 }
})

const failed = part({
  type: 'tool-set_fill',
  toolCallId: 'failed',
  state: 'output-available',
  input: { id: '99:1', color: '#3B82F6' },
  output: { error: 'Node "99:1" not found' }
})

const described = part({
  type: 'tool-describe',
  toolCallId: 'describe',
  state: 'output-available',
  input: { id: '12:4', depth: 2 },
  output: { id: '12:4', role: 'section', issues: ['Text overflows its frame'] }
})

const searched = part({
  type: 'tool-search_web',
  toolCallId: 'web-search',
  state: 'output-available',
  input: { query: 'SaaS pricing page best practices 2030', numResults: 3 },
  output: {
    results: [
      {
        url: 'https://www.example.com/blog/pricing-pages',
        title: 'What makes a pricing page convert',
        publishedAt: '2030-03-14T00:00:00.000Z',
        author: 'Ada Lovelace',
        text: 'Lead with the plan most teams choose, keep three tiers or fewer, and put the annual discount next to the toggle rather than in a footnote.'
      },
      {
        url: 'https://design.example.org/patterns/pricing',
        title:
          'Pricing table patterns: a complete guide to comparing plans, tiers and features that users love',
        publishedAt: null,
        author: null,
        text: 'Comparison tables work when features differ in kind; when they differ only in limits, a single slider reads faster.'
      },
      {
        url: 'https://news.example.net/2030/pricing-research',
        title: '',
        publishedAt: '2030-01-02T00:00:00.000Z',
        author: null,
        text: ''
      }
    ]
  }
})

const UNSPLASH_REFERRAL = '?utm_source=openpencil&utm_medium=referral'

function stockPhoto(sourceId: string, photographer: string, description: string) {
  return {
    id: `unsplash:${sourceId}`,
    description,
    width: 1600,
    height: 1067,
    thumbnailURL: `data:image/png;base64,${PHOTO_PNG}`,
    photographer,
    photographerURL: `https://unsplash.com/@${sourceId}${UNSPLASH_REFERRAL}`,
    pageURL: `https://unsplash.com/photos/${sourceId}${UNSPLASH_REFERRAL}`,
    service: {
      name: 'unsplash',
      label: 'Unsplash',
      siteURL: `https://unsplash.com/${UNSPLASH_REFERRAL}`
    }
  }
}

const sunset = stockPhoto('ann', 'Ann Lee', 'orange sunset over a mountain ridge')
const ridge = stockPhoto('kai', 'Kai Nakamura-Okonkwo', 'hikers on a ridge at dusk')

const photosSearched = part({
  type: 'tool-search_stock_photos',
  toolCallId: 'stock-photo-search',
  state: 'output-available',
  input: { searches: [{ query: 'mountain sunset' }, { query: 'quokka on a skateboard' }] },
  output: {
    searches: [
      { query: 'mountain sunset', photos: [sunset, ridge] },
      {
        query: 'quokka on a skateboard',
        photos: [],
        error: 'No photos for "quokka on a skateboard"'
      }
    ]
  }
})

const photosPlaced = part({
  type: 'tool-place_stock_photos',
  toolCallId: 'stock-photo-place',
  state: 'output-available',
  input: { placements: [{ id: '0:5', photo: 'unsplash:ann' }] },
  output: { placed: 1, failed: 0, results: [{ id: '0:5', photo: sunset }] }
})

const photoChange: ToolChange = {
  toolCallId: 'stock-photo-place',
  pageId: '0:1',
  nodeIds: ['0:5'],
  jsx: {
    before: '<Rectangle name="Hero" w={320} h={180} bg="#3A3A3E" />',
    after:
      '<Rectangle name="Hero" w={320} h={180} fills={[{ type: "IMAGE", imageScaleMode: "FILL" }]} />'
  },
  images: {
    before: png(PLACEHOLDER_PNG),
    after: png(PHOTO_PNG),
    highlight: png(PHOTO_HIGHLIGHT_PNG),
    width: 96,
    height: 56,
    changedRatio: 0.6
  }
}

interface Args {
  parts: ToolCallPart[]
}

const meta = preview.type<{ args: Args }>().meta({
  title: 'App/Chat/Tool Calls',
  component: ChatToolCallGroup,
  args: { parts: [rendered] },
  render: (args) => ({
    components: { ChatToolCallGroup },
    setup: () => ({ args }),
    template: '<div class="w-80"><ChatToolCallGroup v-bind="args" /></div>'
  })
})

export const Rendered = meta.story()
export const StreamingRender = meta.story({ args: { parts: [streaming] } })
export const ExportedImage = meta.story({ args: { parts: [exported] } })
export const Failed = meta.story({ args: { parts: [failed] } })
export const LongRun = meta.story({
  args: { parts: [described, rendered, failed, exported, { ...streaming, toolCallId: 'last' }] }
})
export const WebSearch = meta.story({ args: { parts: [searched] } })

/** An agent's own call as its ACP reply records it: titled by what it does, with its files. */
function agentCall(fields: Record<string, unknown> & { title: string }): ToolCallPart {
  return part({ type: `tool-${fields.title}`, state: 'output-available', output: {}, ...fields })
}

const readSkill = agentCall({
  toolCallId: 'agent-read',
  title: "Read file '/Users/example/.codex/skills/design/SKILL.md'",
  toolMetadata: {
    agentStep: { action: 'read', paths: ['/Users/example/.codex/skills/design/SKILL.md'] }
  },
  input: { command: 'cat SKILL.md' }
})

const generatedImage = agentCall({
  toolCallId: 'agent-image',
  title: 'Image generation',
  toolMetadata: { agentStep: { action: 'image' } },
  input: { id: 'exec-1' },
  output: {
    revisedPrompt: 'A neon city at night in the rain',
    base64: PHOTO_PNG,
    mimeType: 'image/png'
  }
})

const failedCopy = part({
  type: 'tool-cp /Users/example/.codex/generated_images/cover.png ./cover.png',
  toolCallId: 'agent-copy',
  title: 'cp /Users/example/.codex/generated_images/cover.png ./cover.png',
  toolMetadata: { agentStep: { action: 'command' } },
  state: 'output-error',
  input: { command: 'cp /Users/example/.codex/generated_images/cover.png ./cover.png' },
  errorText: 'Operation not permitted'
})

const imageFilled = part({
  type: 'tool-set_image_fill',
  toolCallId: 'fill',
  state: 'output-available',
  input: { id: '12:4', image_path: 'cover.png' },
  output: { id: '12:4' }
})

/**
 * A coding agent's run: reading and checking fold into one quiet row each, its own steps are
 * titled by what they do, and a failure it went on past shows as a detail, not an error.
 */
export const AgentRun = meta.story({
  args: {
    parts: [readSkill, generatedImage, failedCopy, imageFilled, described, exported]
  },
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement)
    await userEvent.click(canvas.getByRole('button', { name: 'Earlier steps: 4' }))
    await waitFor(() => expect(canvas.getByText('Generate an image')).toBeVisible())
    await expect(canvas.getByText('Run a command')).toBeVisible()
    await expect(canvas.queryByText(/exec-1|\/Users\/example/)).toBeNull()
    await expect(canvasElement.querySelector('[data-tool-state="recovered"]')).toBeTruthy()
    await expect(canvasElement.querySelector('[data-tool-state="error"]')).toBeNull()
  }
})
export const StockPhotos = meta.story({
  args: { parts: [photosSearched, photosPlaced] },
  // The editor records what the call changed as it runs; the story records it up front.
  beforeEach: () => setToolChange(photoChange)
})

function running(index: number): ToolCallPart {
  return part({
    type: 'tool-render',
    toolCallId: `running-${index}`,
    input: { jsx: `<Frame name="Card ${index}" w={320} />` }
  })
}

/** An agent starting calls one after another; the folded run's last row follows the newest. */
export const RunningCalls = meta.story({
  render: () => ({
    components: { ChatToolCallGroup },
    setup() {
      const parts = ref<ToolCallPart[]>([described, rendered, failed, running(1)])
      const start = () => {
        parts.value = [...parts.value, running(parts.value.length)]
      }
      return { parts, start }
    },
    template: `<div class="w-80 space-y-2">
      <ChatToolCallGroup :parts="parts" />
      <button type="button" @click="start">Start a call</button>
    </div>`
  }),
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement)
    const spinner = () => {
      const rows = canvasElement.querySelectorAll('[data-slot="chat-tool-call"]')
      return rows[rows.length - 1]?.querySelector('[data-state="pending"] svg')
    }
    const turning = spinner()
    await expect(turning).toBeTruthy()
    for (const shown of ['Card 4', 'Card 5']) {
      await userEvent.click(canvas.getByRole('button', { name: 'Start a call' }))
      await waitFor(() => expect(canvas.getByText(shown, { exact: false })).toBeVisible())
      // The row shows the new call with the spinner it had, so the turn does not start over.
      await expect(spinner()).toBe(turning)
    }
  }
})

const waiting = part({
  type: 'dynamic-tool',
  toolName: 'mcp__linear__create_issue',
  toolCallId: 'approval',
  state: 'approval-requested',
  input: { title: 'Pricing page overflows on mobile', team: 'Design' },
  approval: { id: 'approval-1' }
})

const denied = part({
  type: 'dynamic-tool',
  toolName: 'mcp__linear__create_issue',
  toolCallId: 'denied',
  state: 'output-denied',
  input: { title: 'Pricing page overflows on mobile', team: 'Design' },
  approval: { id: 'approval-2', approved: false }
})

/** A call to an outside MCP tool waits for the person, listing what it would send. */
export const WaitingForApproval = meta.story({
  render: () => ({
    components: { ChatToolCallGroup },
    setup() {
      provide(CHAT_TOOL_APPROVAL, { answerable: () => true, answer: () => undefined })
      return { parts: [described, waiting] }
    },
    template: '<div class="w-80"><ChatToolCallGroup :parts="parts" /></div>'
  })
})

/** Answering a waiting call records the answer, and the call no longer asks. */
export const AnsweringApproval = meta.story({
  render: () => ({
    components: { ChatToolCallGroup },
    setup() {
      const answered = ref<string | null>(null)
      provide(CHAT_TOOL_APPROVAL, {
        answerable: () => answered.value === null,
        answer: (id, approved) => {
          answered.value = `${id}: ${approved ? 'allowed' : 'denied'}`
        }
      })
      return { parts: [described, waiting], answered }
    },
    template: `<div class="w-80 space-y-2">
      <ChatToolCallGroup :parts="parts" />
      <p v-if="answered">{{ answered }}</p>
    </div>`
  }),
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement)
    await expect(canvas.getByText('Allow this tool call?')).toBeVisible()
    // What the call would send shows field by field, as an agent's permission question shows it.
    await expect(canvas.getByText('Pricing page overflows on mobile')).toBeVisible()
    await userEvent.click(canvas.getByRole('button', { name: 'Allow' }))
    await expect(canvas.getByText('approval-1: allowed')).toBeVisible()
    await expect(canvas.queryByRole('button', { name: 'Allow' })).toBeNull()
  }
})

export const Denied = meta.story({ args: { parts: [denied] } })
