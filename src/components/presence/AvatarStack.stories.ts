import preview from '#storybook/preview'

import AvatarStack from './AvatarStack.vue'
import { room } from './examples/room'
import type { PresencePersonRow } from './rows'

type Args = {
  people: PresencePersonRow[]
  max: number
  size: 'sm' | 'md'
  label: string
}

const meta = preview.type<{ args: Args }>().meta({
  title: 'App/Collaboration/Avatar Stack',
  component: AvatarStack,
  tags: ['autodocs'],
  args: { people: room, max: 3, size: 'sm', label: 'In this room: Dana, Ana, Ben' },
  render: (args) => ({
    components: { AvatarStack },
    setup: () => ({ args }),
    template: '<div class="bg-panel p-4"><AvatarStack v-bind="args" /></div>'
  })
})

export const Room = meta.story()

export const Large = meta.story({
  args: { size: 'md' }
})

export const MoreThanFit = meta.story({
  args: { max: 2 }
})

export const Alone = meta.story({
  args: { people: room.slice(0, 1), label: 'In this room: Dana' }
})
