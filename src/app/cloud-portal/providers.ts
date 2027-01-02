import { inject } from 'vue'

import { cloudSocialProviderName, type CloudSocialProvider } from '@open-pencil/cloud/contract'

import { PORTAL_CONTEXT } from './context'

/** What to call a sign-in provider: its own name, or what this server calls its own provider. */
export function usePortalProviderName() {
  // Pages shown on their own, as in Storybook, have no server to ask.
  const portal = inject(PORTAL_CONTEXT, null)
  return (provider: CloudSocialProvider): string =>
    cloudSocialProviderName(provider, portal?.discovery.authentication.oidcName)
}
