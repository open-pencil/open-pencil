import { TooltipProvider } from 'reka-ui'
import { expect, userEvent, within } from 'storybook/test'

import { provideChatChoices } from '@/app/ai/chat/document'
import { createChatChoices } from '@/app/ai/chat/thinking'
import AppButton from '@/components/ui/button/AppButton.vue'
import AppSelect from '@/components/ui/select/AppSelect.vue'

import preview from '#storybook/preview'

import ChatComposer from './ChatComposer.vue'
import ChatHistory from './ChatHistory.vue'
import ChatThinkingSelect from './ChatThinkingSelect.vue'
import ChatTranscript from './ChatTranscript.vue'
import { useConversations } from './stories/useConversations'

interface Args {
  initialChat: string
  narrow: boolean
}
const meta = preview.type<{ args: Args }>().meta({
  title: 'App/Chat/Playground',
  args: { initialChat: 'dashboard', narrow: false },
  parameters: {
    docs: {
      description: {
        component:
          'The real transcript and composer, composed with isolated story fixtures. Controls above the panel are test controls, not the proposed history UI. No credentials, model calls, document edits, or persistence.'
      }
    }
  },
  render: (args) => ({
    components: {
      ChatHistory,
      ChatComposer,
      ChatThinkingSelect,
      ChatTranscript,
      TooltipProvider,
      AppSelect,
      AppButton
    },
    setup() {
      provideChatChoices(createChatChoices())
      return { args, ...useConversations(args.initialChat) }
    },
    template: `
      <TooltipProvider>
        <div class="max-w-full space-y-3">
          <fieldset class="max-w-105 space-y-2 rounded border border-border p-3 text-xs">
            <legend class="px-1 text-muted">Story controls — not saved</legend>
            <AppSelect v-model="selectedId" label="Test conversation" :options="options" />
            <div class="flex gap-2">
              <AppButton size="xs" @click="newChat">New fixture</AppButton>
              <AppButton size="xs" @click="removeChat">Delete fixture</AppButton>
            </div>
            <label v-if="selected" class="flex items-center gap-2">Title
              <input v-model="selected.title" class="min-w-0 flex-1 rounded border border-border bg-input p-1" />
            </label>
          </fieldset>
          <section aria-label="Chat preview" :data-narrow="args.narrow" class="flex h-155 w-105 max-w-full flex-col overflow-hidden rounded-xl border border-border bg-panel data-[narrow=true]:w-75">
            <ChatHistory
              :saved="hasSavedConversation"
              :conversations="conversationOptions"
              :selected-id="selectedId"
              @select="selectConversation"
              @create="newChat"
              @rename="renameChat"
              @delete="removeChat"
              @copy-debug="copyDiagnostics"
            />
            <ChatTranscript
              v-if="selected"
              :key="selected.id"
              :messages="selected.messages"
              :presentations="presentations"
              :status="selected.status"
              interactive
              @regenerate="regenerate"
              @edit="resend"
            />
            <p v-if="notice" role="status" class="px-3 py-2 text-xs text-muted">{{ notice }}</p>
            <ChatComposer
              :key="selectedId"
              :status="selected?.status ?? 'ready'"
              @submit="submit"
              @stop="stop"
            >
              <template #model>
                <div class="@container flex min-w-0 items-center">
                  <AppSelect
                    v-model="profile"
                    label="Mock model profile"
                    :options="profileOptions"
                    :ui="{ trigger: 'min-w-0 shrink' }"
                  />
                  <ChatThinkingSelect />
                </div>
              </template>
            </ChatComposer>
          </section>
        </div>
      </TooltipProvider>`
  })
})
export const Conversations = meta.story()
export const Interaction = meta.story({
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement)
    await userEvent.click(canvas.getByRole('button', { name: 'New fixture' }))
    await userEvent.type(
      canvas.getByRole('textbox', { name: /^Describe a change/ }),
      'Make a dashboard'
    )
    await userEvent.click(canvas.getByRole('button', { name: 'Send message' }))
    await expect(await canvas.findByText(/local preview response/)).toBeVisible()
    const title = canvas.getByRole('textbox', { name: 'Title' })
    await expect(title).toHaveValue('Make a dashboard')
    await userEvent.clear(title)
    await userEvent.type(title, 'My dashboard')
    await userEvent.click(canvas.getByRole('button', { name: 'Delete fixture' }))
    await expect(title).toHaveValue('Monthly expense dashboard')
    await expect(canvas.getByRole('button', { name: /^Done Create Frame\b/ })).toBeVisible()
  }
})
export const Empty = meta.story({ args: { initialChat: 'empty' } })
export const Streaming = meta.story({ args: { initialChat: 'streaming' } })
export const ToolError = meta.story({ args: { initialChat: 'error' } })
export const RevertedReply = meta.story({ args: { initialChat: 'reverted' } })
export const FailedRequest = meta.story({
  args: { initialChat: 'failed-request' },
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement)
    // Only the unanswered request offers to go again; the earlier reply does not regenerate.
    await expect(canvas.queryByRole('button', { name: 'Regenerate' })).toBeNull()
    await userEvent.click(canvas.getByRole('button', { name: 'Retry' }))
    // The new reply is now the last message, so it offers to regenerate instead.
    await expect(await canvas.findByRole('button', { name: 'Regenerate' })).toBeVisible()
    await expect(canvas.queryByRole('button', { name: 'Retry' })).toBeNull()
  }
})
export const Narrow = meta.story({ args: { narrow: true } })
export const LongTitle = meta.story({ args: { initialChat: 'long-title', narrow: true } })
