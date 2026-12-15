import { fn } from 'storybook/test'

import preview from '#storybook/preview'

import CloudShareDialog from './CloudShareDialog.vue'
import type { ShareLinkState, ShareMember } from './types'

type Args = {
  members: ShareMember[]
  link: ShareLinkState
  canManage: boolean
  copied: boolean
  sendsLink: boolean
  onInvite: (email: string, permission: string) => void
}

const members: ShareMember[] = [
  {
    id: 'user-ana',
    name: 'Ana Duarte',
    email: 'ana@studio.example',
    permission: 'owner',
    you: true
  },
  { id: 'user-ben', name: 'Ben Ortiz', email: 'ben@studio.example', permission: 'edit' },
  { id: 'user-mia', name: 'Mia Chen', email: 'mia@client.example', permission: 'view' },
  {
    id: 'invite-chloe',
    name: 'chloe@agency.example',
    email: 'chloe@agency.example',
    permission: 'edit',
    pendingUntil: 'in 6 days'
  }
]

const meta = preview.type<{ args: Args }>().meta({
  title: 'App/Cloud/Share Dialog',
  tags: ['autodocs'],
  args: {
    members,
    link: { access: 'restricted' },
    canManage: true,
    copied: false,
    sendsLink: false,
    onInvite: fn()
  },
  render: (args) => ({
    components: { CloudShareDialog },
    setup: () => ({ args }),
    template: `
      <div class="h-160">
        <CloudShareDialog
          :open="true"
          document-name="Homepage redesign"
          :workspace="{ name: 'Design team', memberCount: 4, permission: 'edit' }"
          :members="args.members"
          :link="args.link"
          :can-manage="args.canManage"
          :copied="args.copied"
          :sends-link="args.sendsLink"
          @invite="args.onInvite"
        />
      </div>`
  })
})

export const OnlyPeopleWithAccess = meta.story()

export const AnyoneWithTheLink = meta.story({
  args: { link: { access: 'link', permission: 'view', copyable: true } }
})

export const LinkCopied = meta.story({
  args: { link: { access: 'link', permission: 'view', copyable: true }, copied: true }
})

/** On a phone the link goes out through the system share sheet instead of the clipboard. */
export const LinkSentFromPhone = meta.story({
  args: { link: { access: 'link', permission: 'view', copyable: true }, sendsLink: true }
})

export const LinkMadeOnAnotherDevice = meta.story({
  args: { link: { access: 'link', permission: 'edit', copyable: false } }
})

export const ViewerCannotManage = meta.story({
  args: {
    canManage: false,
    members: members.map((member) => ({ ...member, you: member.id === 'user-mia' })),
    link: { access: 'link', permission: 'view', copyable: true }
  }
})
