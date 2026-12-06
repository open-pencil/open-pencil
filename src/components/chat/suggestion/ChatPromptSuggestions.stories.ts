import type { Meta, StoryObj } from '@storybook/vue3-vite'
import { expect, fn, userEvent, waitFor, within } from 'storybook/test'

import {
  promptSuggestionGroupsFor,
  type PromptSuggestionGroup
} from '@/app/ai/chat/suggestions/list'

import ChatPromptSuggestions from './ChatPromptSuggestions.vue'

type SuggestionStoryArgs = {
  groups: readonly PromptSuggestionGroup[]
  onPick?: (text: string) => void
}

const meta = {
  title: 'App/Chat/Prompt Suggestions',
  component: ChatPromptSuggestions,
  parameters: { layout: 'centered' },
  render: (args) => ({
    components: { ChatPromptSuggestions },
    setup: () => ({ args }),
    template:
      '<div class="w-80 rounded-xl bg-panel p-4 text-surface"><ChatPromptSuggestions v-bind="args" /></div>'
  })
} satisfies Meta<SuggestionStoryArgs>

export default meta
type Story = StoryObj<SuggestionStoryArgs>

/** A blank design page offers what to start with. */
export const BlankDesign: Story = {
  args: { groups: promptSuggestionGroupsFor('design', false), onPick: fn() }
}

/** A page with layers offers what to do with them first. */
export const DesignWithLayers: Story = {
  args: { groups: promptSuggestionGroupsFor('design', true) }
}

/** A board's requests are few enough to list at once. */
export const Board: Story = {
  args: { groups: promptSuggestionGroupsFor('board', false) }
}

export const Slides: Story = {
  args: { groups: promptSuggestionGroupsFor('slides', false) }
}

/** A chip opens its requests, the arrow returns to the chips, and a request hands over its text. */
export const OpeningAndPicking: Story = {
  args: { groups: promptSuggestionGroupsFor('design', false), onPick: fn() },
  play: async ({ args, canvasElement }) => {
    const canvas = within(canvasElement)
    await userEvent.click(canvas.getByRole('button', { name: 'Components' }))
    await waitFor(() =>
      expect(canvas.getByRole('button', { name: /^Component with variants/ })).toHaveFocus()
    )
    await userEvent.click(canvas.getByRole('button', { name: 'All examples' }))
    await waitFor(() => expect(canvas.getByRole('button', { name: 'Components' })).toHaveFocus())
    await userEvent.click(canvas.getByRole('button', { name: 'Graphics' }))
    await userEvent.click(canvas.getByRole('button', { name: /^Poster/ }))
    await expect(args.onPick).toHaveBeenCalledOnce()
  }
}
