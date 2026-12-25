import { expect, test } from 'bun:test'

import { h, type VNode } from 'vue'

import { asDouble } from '@open-pencil/test-support/doubles'
import '@open-pencil/test-support/vue/sfc'
import { createTestRenderer, hostNode } from '@open-pencil/test-support/vue/renderer'

import { providePortal, type PortalContext } from '@/app/cloud-portal/context'

/** The props the section hands to the first component of this type in its render tree. */
function propsOf(vnode: VNode, type: unknown): Record<string, unknown> | undefined {
  if (vnode.type === type) return vnode.component?.props
  if (vnode.component) return propsOf(vnode.component.subTree, type)
  const children = Array.isArray(vnode.children) ? (vnode.children as VNode[]) : []
  return children.map((child) => propsOf(child, type)).find(Boolean)
}

test('a passkey alone leaves the authenticator app off and able to be set up', async () => {
  const { default: SecuritySection } =
    await import('@/components/cloud-portal/sections/SecuritySection.vue')
  const { default: PortalAccountSecurity } =
    await import('@/components/cloud-portal/account/PortalAccountSecurity.vue')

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
  let section: VNode | undefined
  const app = createTestRenderer().createApp({
    setup() {
      providePortal(portal)
      return () => (section = h(SecuritySection))
    }
  })
  app.mount(root)
  await new Promise((resolve) => setTimeout(resolve, 0))

  const authenticator = section && propsOf(section, PortalAccountSecurity)?.authenticator
  app.unmount()
  expect(authenticator).toEqual({ available: true, on: false })
})
