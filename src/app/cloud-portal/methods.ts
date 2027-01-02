import { isKnownSocialProvider } from '@open-pencil/cloud/contract'
import { useMessages } from '@open-pencil/vue/i18n'

import { usePortalProviderName } from './providers'

/**
 * Words for a way an account signs in: `credential` is its password, and a provider keeps its
 * own name; one the portal does not know reads as the server named it.
 */
export function usePortalSignInMethodLabel() {
  const messages = useMessages('cloud/portal')
  const providerName = usePortalProviderName()
  return (provider: string): string => {
    if (provider === 'credential') return messages.value.password
    return isKnownSocialProvider(provider) ? providerName(provider) : provider
  }
}
