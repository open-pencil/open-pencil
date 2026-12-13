import { expect, fn, userEvent, within } from 'storybook/test'

import type { FollowTarget } from '@/app/presence/types'
import { colors, room } from '@/components/presence/examples/room'
import type { PresencePersonRow } from '@/components/presence/rows'

import preview from '#storybook/preview'

import PresenceAvatars from './PresenceAvatars.vue'

const crowd: PresencePersonRow[] = [
  ...room,
  { clientId: 4, name: 'Cleo', color: colors.cleo, agents: [] },
  { clientId: 5, name: 'Eli', color: colors.ben, agents: [] },
  { clientId: 6, name: 'Fay', color: colors.ana, agents: [] }
]

type Args = {
  rows: PresencePersonRow[]
  following: FollowTarget | null
  connected: boolean
  canLeave: boolean
}

const meta = preview
  .type<{ args: Args & { onFollow: () => void; onRename: () => void; onLeave: () => void } }>()
  .meta({
    title: 'App/Collaboration/Presence Avatars',
    component: PresenceAvatars,
    tags: ['autodocs'],
    args: {
      rows: room,
      following: null,
      connected: true,
      canLeave: true,
      onFollow: fn(),
      onRename: fn(),
      onLeave: fn()
    },
    render: (args) => ({
      components: { PresenceAvatars },
      setup: () => ({ args }),
      template:
        '<div class="flex justify-end bg-panel p-3 pb-48"><PresenceAvatars v-bind="args" /></div>'
    })
  })

export const Room = meta.story()

export const FollowingSomeone = meta.story({
  args: { following: { kind: 'person', clientId: 2 } }
})

export const YourMenu = meta.story({
  play: async ({ canvasElement, args }) => {
    const canvas = within(canvasElement)
    await userEvent.click(canvas.getByRole('button', { name: 'Dana (you)' }))
    const menu = within(document.body)
    await userEvent.click(await menu.findByRole('button', { name: 'Leave room' }))
    await expect(args.onLeave).toHaveBeenCalledOnce()
  }
})

export const ManyPeople = meta.story({
  args: { rows: crowd }
})

export const Alone = meta.story({
  args: { rows: room.slice(0, 1), connected: false, canLeave: false }
})

/** You and Ana are in the voice call: Ana is speaking and you are muted. */
export const InVoiceCall = meta.story({
  args: {
    rows: room.map((row, index) => {
      if (index === 0) return { ...row, voice: { muted: true, speaking: false } }
      if (index === 1) return { ...row, voice: { muted: false, speaking: true } }
      return row
    })
  }
})
