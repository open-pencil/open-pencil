import { expect, fn, userEvent, within } from 'storybook/test'

import type { PendingRoomStatus } from '@open-pencil/collab'

import preview from '#storybook/preview'

import RoomScreen from './RoomScreen.vue'

type Args = {
  status: PendingRoomStatus
  sender: string | null
  othersWaiting: string[]
  name: string
  link: string
  desktopLink: string | null
  downloadURL: string | null
  onLeave: () => void
  onRename: (name: string) => void
}

const meta = preview.type<{ args: Args }>().meta({
  title: 'App/Collaboration/Room Screen',
  component: RoomScreen,
  tags: ['autodocs'],
  args: {
    status: 'waiting',
    sender: null,
    othersWaiting: [],
    name: 'Teal Fox',
    link: 'https://app.openpencil.dev/room/abcdefghijklmnopqrstuvwxyz012345',
    desktopLink: null,
    downloadURL: null,
    onLeave: fn(),
    onRename: fn()
  },
  render: (args) => ({
    components: { RoomScreen },
    setup: () => ({ args }),
    template: '<div class="relative h-120 bg-canvas"><RoomScreen v-bind="args" /></div>'
  })
})

export const Connecting = meta.story({
  args: { status: 'connecting' }
})

export const LookingForPeople = meta.story({
  args: { status: 'looking' }
})

export const ReceivingTheFile = meta.story({
  args: { status: 'receiving', sender: 'Ana' }
})

export const Unreachable = meta.story({
  args: { status: 'unreachable' }
})

export const WaitingWithOthers = meta.story({
  args: { othersWaiting: ['Ben', 'Teal Fox'] }
})

export const Waiting = meta.story()

export const WaitingInDesktopBrowser = meta.story({
  args: {
    desktopLink: 'openpencil://join?room=abcdefghijklmnopqrstuvwxyz012345',
    downloadURL: 'https://github.com/open-pencil/open-pencil/releases/latest'
  }
})

export const Actions = meta.story({
  play: async ({ canvasElement, args }) => {
    const canvas = within(canvasElement)
    await userEvent.click(canvas.getByRole('button', { name: 'Copy link' }))
    // The button says so in place.
    await expect(await canvas.findByRole('button', { name: 'Copied' })).toBeVisible()
    await userEvent.click(canvas.getByRole('button', { name: 'Leave' }))
    await expect(args.onLeave).toHaveBeenCalledOnce()
  }
})

export const Rename = meta.story({
  play: async ({ canvasElement, args }) => {
    const canvas = within(canvasElement)
    await userEvent.click(canvas.getByRole('button', { name: 'Change' }))
    const body = within(canvasElement.ownerDocument.body)
    const input = await body.findByLabelText('Your name')
    await userEvent.clear(input)
    await userEvent.type(input, 'Dana{Enter}')
    await expect(args.onRename).toHaveBeenCalledWith('Dana')
  }
})
