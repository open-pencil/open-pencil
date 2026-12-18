import { WebhookTransportError, type WebhookTransport } from '#cloud/server'

import { DEADLINE_MS, isDeadline, withDeadline } from '@open-pencil/std/timing'

import { resolvesPublicly } from './addresses'

/**
 * How a Worker sends webhooks: to hosts that resolve to public addresses alone, unless the server
 * allows private ones, without following redirects, and reading nothing of the answer but its
 * status.
 */
export function createCloudflareWebhookTransport(options: {
  allowPrivateAddresses: boolean
}): WebhookTransport {
  return {
    async send(request) {
      const url = new URL(request.url)
      if (!options.allowPrivateAddresses && !(await resolvesPublicly(url.hostname))) {
        throw new WebhookTransportError('private_address', `${url.hostname} is not public`)
      }
      try {
        return await withDeadline(DEADLINE_MS.slowRequest, async (signal) => {
          const response = await fetch(url, {
            method: 'POST',
            headers: request.headers,
            body: request.body,
            redirect: 'manual',
            signal
          })
          await response.body?.cancel()
          return { status: response.status }
        })
      } catch (error) {
        if (isDeadline(error)) throw new WebhookTransportError('timeout', 'No answer in time')
        throw new WebhookTransportError('network', 'The request failed', { cause: error })
      }
    }
  }
}
