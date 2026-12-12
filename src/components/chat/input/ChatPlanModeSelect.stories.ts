import { expect, userEvent, within } from 'storybook/test'

import { provideChatChoices } from '@/app/ai/chat/document'
import { createChatChoices } from '@/app/ai/chat/thinking'

import preview from '#storybook/preview'

import ChatPlanModeSelect from './ChatPlanModeSelect.vue'

/** The built-in chat's choices, which each story starts in Build. */
const choices = createChatChoices()

type Args = { width: string; planning: boolean }

const meta = preview.type<{ args: Args }>().meta({
  title: 'App/Chat/Plan Mode Select',
  parameters: { layout: 'centered' },
  beforeEach: ({ args }) => {
    choices.planMode.value = args.planning
  },
  render: (args) => ({
    components: { ChatPlanModeSelect },
    setup: () => {
      provideChatChoices(choices)
      return { args }
    },
    template: `
      <div class="rounded-xl bg-input p-2" :style="{ width: args.width }">
        <div class="@container flex min-w-0 items-center gap-0.5">
          <ChatPlanModeSelect />
        </div>
      </div>`
  })
})

/** Build, the chat's own mode; choosing Plan has the next message plan instead. */
export const Build = meta.story({
  args: { width: '22rem', planning: false },
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement)
    await userEvent.click(canvas.getByRole('combobox', { name: 'Mode: Build' }))
    await userEvent.click(within(document.body).getByRole('option', { name: /^Plan/ }))
    await expect(choices.planMode.value).toBe(true)
    // The menu hides the rest of the page until it has closed.
    await expect(await canvas.findByRole('combobox', { name: 'Mode: Plan' })).toBeVisible()
  }
})

/** A narrow composer: the mode folds to its icon, with its name in the tooltip. */
export const Compact = meta.story({
  args: { width: '10rem', planning: true }
})
