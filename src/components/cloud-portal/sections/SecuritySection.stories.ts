import { expect, userEvent, waitFor, within } from 'storybook/test'
import { provide, shallowRef } from 'vue'
import { createMemoryHistory, createRouter, routerKey } from 'vue-router'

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

/** An account with a password and an authenticator, whose session signed in a while ago. */
const signedInLongAgo: PortalContext = {
  ...passkeyOnly,
  api: {
    ...passkeyOnly.api,
    authenticationMethods: async () => ({
      methods: [
        {
          id: 'm1',
          provider: 'credential',
          createdAt: '2026-07-01T00:00:00.000Z',
          canUnlink: false
        }
      ],
      availableSocialProviders: []
    })
  },
  auth: {
    ...passkeyOnly.auth,
    addPasskey: async () => ({ ok: false, failure: 'session-not-fresh' }),
    withEmail: async () => ({ ok: true, value: 'two-step' })
  }
}

const page = { template: '<div />' }
const router = createRouter({
  history: createMemoryHistory(),
  routes: [
    { path: '/', component: page },
    { path: '/auth/two-factor', name: 'two-factor', component: page }
  ]
})

function security(context: PortalContext) {
  return () => ({
    components: { SecuritySection },
    setup() {
      provide(routerKey, router)
      providePortal(context)
    },
    template: '<SecuritySection />'
  })
}

const meta = preview.meta({
  title: 'App/Cloud/Portal/Security',
  parameters: { layout: 'padded' }
})

/** A passkey leaves the authenticator app off, so it can still be set up. */
export const PasskeyOnly = meta.story({
  render: security(passkeyOnly),
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement)
    await expect(await canvas.findByRole('button', { name: 'Set up' })).toBeEnabled()
    await expect(canvas.queryByRole('button', { name: 'Turn off' })).not.toBeInTheDocument()
  }
})

/** Signing in again for a passkey goes on to the second step, which leads back to this page. */
export const SecondStepToAddPasskey = meta.story({
  render: security(signedInLongAgo),
  play: async ({ canvasElement }) => {
    await router.replace('/')
    const canvas = within(canvasElement)
    await userEvent.click(await canvas.findByRole('button', { name: 'Add passkey' }))
    const dialog = within(await within(document.body).findByRole('dialog'))
    await userEvent.type(
      dialog.getByLabelText('Current password'),
      'a sufficiently long password{Enter}'
    )
    await waitFor(() =>
      expect(router.currentRoute.value).toMatchObject({
        name: 'two-factor',
        query: { redirect: '/account/security' }
      })
    )
  }
})
