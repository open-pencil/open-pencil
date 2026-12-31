import { expect, within } from 'storybook/test'
import { shallowRef } from 'vue'

import { createCloudPortalClient } from '@open-pencil/cloud/client'
import { CLOUD_PROTOCOL_VERSION, parseCloudDiscovery } from '@open-pencil/cloud/contract'

import { createPortalAuth } from '@/app/cloud-portal/auth'
import { providePortal, type PortalContext } from '@/app/cloud-portal/context'

import preview from '#storybook/preview'

import SecuritySection from './SecuritySection.vue'

const discovery = parseCloudDiscovery({
  protocolVersion: CLOUD_PROTOCOL_VERSION,
  deployment: 'self-hosted',
  apiURL: 'https://cloud.studio.example/api',
  authURL: 'https://cloud.studio.example/api/auth',
  authentication: { socialProviders: [], enterpriseSSO: false, enrollmentMode: 'open' },
  capabilities: { documents: true, workspaces: true, collaboration: true }
})

/** An account whose only second step is a passkey, which the server counts as two-step sign-in. */
const passkeyOnly: PortalContext = {
  host: 'cloud.studio.example',
  discovery,
  api: {
    ...createCloudPortalClient(),
    authenticationMethods: async () => ({ methods: [], availableSocialProviders: [] }),
    mfaStatus: async () => ({
      mfa: {
        required: false,
        enabled: true,
        totpEnabled: false,
        assured: true,
        totpAvailable: true,
        passkeysAvailable: true,
        recoveryCodesAvailable: true
      }
    }),
    passkeys: async () => ({
      passkeys: [{ id: 'p1', name: 'MacBook Pro', createdAt: '2026-07-01T00:00:00.000Z' }]
    })
  },
  auth: createPortalAuth(discovery),
  account: shallowRef(null),
  refreshAccount: async () => null
}

const meta = preview.meta({
  title: 'App/Cloud/Portal/Security',
  parameters: { layout: 'padded' }
})

/** A passkey leaves the authenticator app off, so it can still be set up. */
export const PasskeyOnly = meta.story({
  render: () => ({
    components: { SecuritySection },
    setup: () => providePortal(passkeyOnly),
    template: '<SecuritySection />'
  }),
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement)
    await expect(await canvas.findByRole('button', { name: 'Set up' })).toBeEnabled()
    await expect(canvas.queryByRole('button', { name: 'Turn off' })).not.toBeInTheDocument()
  }
})
