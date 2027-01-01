import { fn } from 'storybook/test'

import AppConfirmationDialog from '@/components/ui/dialog/AppConfirmationDialog.vue'

import preview from '#storybook/preview'

import CloudSettingsPanel from './CloudSettingsPanel.vue'
import type { CloudServerEntry } from './types'

type Args = {
  servers: CloudServerEntry[]
  listed: boolean
  confirmRemove: boolean
  onConnect: () => void
}

const official: CloudServerEntry = {
  id: 'official',
  host: 'cloud.openpencil.dev',
  kind: 'official',
  account: { id: 'user-ana', name: 'Ana Duarte', email: 'ana@studio.example' },
  session: 'signed-in',
  onHome: true
}
const team: CloudServerEntry = {
  id: 'acme',
  host: 'design.acme.internal',
  kind: 'self-hosted',
  account: { id: 'user-ana-acme', name: 'Ana Duarte', email: 'ana.duarte@acme.example' },
  session: 'signed-in',
  onHome: false
}

const meta = preview.type<{ args: Args }>().meta({
  title: 'App/Settings/Cloud',
  tags: ['autodocs'],
  parameters: { layout: 'fullscreen' },
  args: { servers: [official, team], listed: true, confirmRemove: false, onConnect: fn() },
  render: (args) => ({
    components: { CloudSettingsPanel, AppConfirmationDialog },
    setup: () => ({ args }),
    template: `
      <div class="flex h-140 bg-panel p-6">
        <div class="flex w-full max-w-2xl flex-col">
          <CloudSettingsPanel :servers="args.servers" :listed="args.listed" @connect="args.onConnect" />
        </div>
        <AppConfirmationDialog
          :open="args.confirmRemove"
          tone="danger"
          heading="Disconnect design.acme.internal?"
          description="You’re signed out and its workspaces leave Home on this device. 2 documents have changes that haven’t reached the server yet; disconnecting discards them."
          cancel-label="Cancel"
          confirm-label="Disconnect and discard changes"
        />
      </div>`
  })
})

export const TwoServers = meta.story()
export const SignInExpired = meta.story({
  args: { servers: [official, { ...team, session: 'expired' }] }
})
export const NoServers = meta.story({ args: { servers: [] } })
/** Before the hosted service takes this editor, only a self-hosted server is offered. */
export const BeforeLaunch = meta.story({ args: { servers: [], listed: false } })
export const RemoveWithUnsavedChanges = meta.story({ args: { confirmRemove: true } })
