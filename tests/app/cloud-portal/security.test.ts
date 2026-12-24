import { expect, test } from 'bun:test'

import { h } from 'vue'

import { asDouble } from '@open-pencil/test-support/doubles'
import '@open-pencil/test-support/vue/sfc'
import { createTestRenderer, hostNode, type HostNode } from '@open-pencil/test-support/vue/renderer'

import { providePortal, type PortalContext } from '@/app/cloud-portal/context'

const text = (node: HostNode): string[] => [node.text.trim(), ...node.children.flatMap(text)]

test('a passkey alone leaves the authenticator app off and able to be set up', async () => {
  const { default: SecuritySection } =
    await import('@/components/cloud-portal/sections/SecuritySection.vue')

  const api = {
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
      passkeys: [{ id: 'key', name: 'Laptop', createdAt: '2026-01-01T00:00:00.000Z' }]
    })
  }
  const portal = asDouble<PortalContext>({
    api,
    discovery: { authentication: {} },
    account: { value: null }
  })
  const root = hostNode()
  const app = createTestRenderer().createApp({
    setup() {
      providePortal(portal)
      return () => h(SecuritySection)
    }
  })
  app.mount(root)
  await new Promise((resolve) => setTimeout(resolve, 0))

  const shown = text(root)
  app.unmount()
  expect(shown).toContain('Set up')
  expect(shown).not.toContain('Turn off')
  expect(shown).not.toContain('New recovery codes')
})
