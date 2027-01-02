import {
  isKnownSocialProvider,
  type CloudSignInMethod,
  type CloudSocialProvider
} from '@open-pencil/cloud/contract'
import { useMessages } from '@open-pencil/vue/i18n'

import { usePortalProviderName } from './providers'

/** Words for where a session or sign-in came from, and for how it signed in. */
export function usePortalDeviceLabels() {
  const messages = useMessages('cloud/portal')
  const providerName = usePortalProviderName()
  function method(value: CloudSignInMethod): string {
    const words = messages.value
    if (isKnownSocialProvider(value)) {
      return words.methodProvider({ provider: providerName(value) })
    }
    const labels: Record<Exclude<CloudSignInMethod, CloudSocialProvider>, string> = {
      password: words.methodPassword,
      passkey: words.methodPasskey,
      'two-step': words.methodTwoStep,
      'email-link': words.methodEmailLink,
      desktop: words.methodDesktop,
      other: words.methodOther
    }
    return labels[value]
  }
  /** The app, or the browser and system the server read, such as "Chrome 141 on macOS". */
  function device(value: {
    method: CloudSignInMethod | null
    browser: string | null
    system: string | null
  }): string {
    const words = messages.value
    if (value.method === 'desktop') return words.desktopApp
    if (value.browser && value.system) {
      return words.browserOn({ browser: value.browser, system: value.system })
    }
    return value.browser ?? value.system ?? words.unknownBrowser
  }
  return { method, device }
}
