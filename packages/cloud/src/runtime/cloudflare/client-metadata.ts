import type { ClientMetadataResourceFetch } from '@better-auth/oauth-provider'

import { resolvesPublicly } from './addresses'

/**
 * How a Worker fetches an app's client metadata document: the plugin asks its transport to refuse
 * any address that is not public, so the host must resolve to public addresses alone
 * (`resolvesPublicly`), and redirects are not followed.
 */
export const fetchClientMetadataOnCloudflare: ClientMetadataResourceFetch = async (input, init) => {
  const url = new URL(input instanceof Request ? input.url : input)
  if (!(await resolvesPublicly(url.hostname))) {
    throw new Error(`${url.hostname} does not resolve to public addresses alone`)
  }
  return fetch(url, { ...init, redirect: 'manual' })
}
