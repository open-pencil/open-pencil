import { fn } from 'storybook/test'

import preview from '#storybook/preview'

import CloudInvitationDialog from './CloudInvitationDialog.vue'
import type { CloudInvitationState, CloudInvitationSummary } from './types'

type Args = {
  state: CloudInvitationState
  invitation: CloudInvitationSummary | null
  account: { email: string } | null
  offerDesktop: boolean
  onAccept: () => void
  onSignIn: () => void
  onOpenInDesktop: () => void
}

const invitation: CloudInvitationSummary = {
  kind: 'document',
  documentName: 'Pricing page',
  inviterName: 'Ana Duarte',
  permission: 'edit',
  expiresIn: '6 days',
  recipientHint: 'b•••@studio.example',
  host: 'cloud.openpencil.dev'
}

const meta = preview.type<{ args: Args }>().meta({
  title: 'App/Cloud/Invitation Dialog',
  tags: ['autodocs'],
  args: {
    state: 'ready',
    invitation,
    account: { email: 'ben@studio.example' },
    offerDesktop: false,
    onAccept: fn(),
    onSignIn: fn(),
    onOpenInDesktop: fn()
  },
  render: (args) => ({
    components: { CloudInvitationDialog },
    setup: () => ({ args }),
    template: `
      <div class="h-150">
        <CloudInvitationDialog :open="true" :state="args.state" :invitation="args.invitation" :account="args.account" :offer-desktop="args.offerDesktop" @accept="args.onAccept" @sign-in="args.onSignIn" @open-in-desktop="args.onOpenInDesktop" />
      </div>`
  })
})

export const Ready = meta.story()
export const Loading = meta.story({ args: { state: 'loading', invitation: null } })
export const SignInFirst = meta.story({ args: { state: 'sign-in', account: null } })
export const UnknownServer = meta.story({
  args: {
    state: 'sign-in',
    account: null,
    invitation: { ...invitation, host: 'design.acme.internal', unknownServer: true }
  }
})
export const WrongAccount = meta.story({
  args: { state: 'wrong-account', account: { email: 'ben.personal@example.com' } }
})
export const ViewOnly = meta.story({
  args: { invitation: { ...invitation, kind: 'document', permission: 'view' } }
})
export const JoinWorkspace = meta.story({
  args: {
    invitation: {
      kind: 'workspace',
      workspaceName: 'Studio',
      role: 'editor',
      inviterName: 'Ana Duarte',
      expiresIn: '6 days',
      recipientHint: 'b•••@studio.example',
      host: 'cloud.openpencil.dev'
    }
  }
})
export const OfferDesktopApp = meta.story({ args: { offerDesktop: true } })
export const OfferDesktopAppBeforeSignIn = meta.story({
  args: { state: 'sign-in', account: null, offerDesktop: true }
})
export const Unavailable = meta.story({ args: { state: 'unavailable' } })
