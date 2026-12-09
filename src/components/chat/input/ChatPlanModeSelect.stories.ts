import type { Meta, StoryObj } from '@storybook/vue3-vite'
import { expect, userEvent, within } from 'storybook/test'

import { provideChatChoices } from '@/app/ai/chat/document'
import { createChatChoices } from '@/app/ai/chat/thinking'

import ChatPlanModeSelect from './ChatPlanModeSelect.vue'

/** The built-in chat's choices, which each story starts in Build. */
const choices = createChatChoices()

type Args = { width: string; planning: boolean }

const meta = {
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
} satisfies Meta<Args>

export default meta
type Story = StoryObj<typeof meta>

/** Build, the chat's own mode; choosing Plan has the next message plan instead. */
export const Build: Story = {
  args: { width: '22rem', planning: false },
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement)
    await userEvent.click(canvas.getByRole('combobox', { name: 'Mode: Build' }))
    await userEvent.click(within(document.body).getByRole('option', { name: /^Plan/ }))
    await expect(choices.planMode.value).toBe(true)
    // The menu hides the rest of the page until it has closed.
    await expect(await canvas.findByRole('combobox', { name: 'Mode: Plan' })).toBeVisible()
  }
}

/** A narrow composer: the mode folds to its icon, with its name in the tooltip. */
export const Compact: Story = {
  args: { width: '10rem', planning: true }
}
