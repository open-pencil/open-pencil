import { isIP } from 'node:net'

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
      try {
        // One deadline for the lookup and the request, so a slow resolver holds up no more.
        return await withDeadline(DEADLINE_MS.slowRequest, async (signal) => {
          // A Worker's `fetch` takes no IP addresses, so retrying one would never help.
          if (isIP(url.hostname.replace(/^\[|\]$/g, '')) !== 0) {
            throw new WebhookTransportError(
              'invalid_address',
              'Workers cannot send to IP addresses'
            )
          }
          if (!options.allowPrivateAddresses && !(await resolvesPublicly(url.hostname))) {
            throw new WebhookTransportError('private_address', `${url.hostname} is not public`)
          }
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
        if (error instanceof WebhookTransportError) throw error
        if (isDeadline(error)) throw new WebhookTransportError('timeout', 'No answer in time')
        throw new WebhookTransportError('network', 'The request failed', { cause: error })
      }
    }
  }
}
