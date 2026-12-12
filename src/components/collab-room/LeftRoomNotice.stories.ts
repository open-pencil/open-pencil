import { expect, fn, userEvent, within } from 'storybook/test'

import preview from '#storybook/preview'

import LeftRoomNotice from './LeftRoomNotice.vue'

type Args = { onDismiss: () => void }

const meta = preview.type<{ args: Args }>().meta({
  title: 'App/Collaboration/Left Room Notice',
  component: LeftRoomNotice,
  tags: ['autodocs'],
  args: { onDismiss: fn() },
  render: (args) => ({
    components: { LeftRoomNotice },
    setup: () => ({ args }),
    template: '<div class="relative h-40 bg-canvas"><LeftRoomNotice v-bind="args" /></div>'
  })
})

export const Default = meta.story()

export const Dismiss = meta.story({
  play: async ({ canvasElement, args }) => {
    await userEvent.click(within(canvasElement).getByRole('button', { name: 'Dismiss' }))
    await expect(args.onDismiss).toHaveBeenCalledOnce()
  }
})
