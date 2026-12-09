import { expect, fn, userEvent, within } from 'storybook/test'

import preview from '#storybook/preview'

import ChatPlanCard from './ChatPlanCard.vue'

type PlanStoryArgs = {
  specId: string
  canBuild?: boolean
  onBuild?: () => void
}

const meta = preview.type<{ args: PlanStoryArgs }>().meta({
  title: 'App/Chat/Plan Card',
  component: ChatPlanCard,
  parameters: { layout: 'centered' },
  render: (args) => ({
    components: { ChatPlanCard },
    setup: () => ({ args }),
    template:
      '<div class="w-96 rounded-xl bg-panel p-4 text-surface"><ChatPlanCard v-bind="args" /></div>'
  })
})

/** A plan ready to build: Build sends it on as the person's message. */
export const Ready = meta.story({
  args: { specId: '1:2', canBuild: true, onBuild: fn() },
  play: async ({ args, canvasElement }) => {
    const canvas = within(canvasElement)
    await userEvent.click(canvas.getByRole('button', { name: 'Build' }))
    await expect(args.onBuild).toHaveBeenCalledOnce()
  }
})

/** While the chat is busy, the plan waits to be built. */
export const Busy = meta.story({
  args: { specId: '1:2', canBuild: false },
  play: async ({ canvasElement }) => {
    await expect(within(canvasElement).getByRole('button', { name: 'Build' })).toBeDisabled()
  }
})
