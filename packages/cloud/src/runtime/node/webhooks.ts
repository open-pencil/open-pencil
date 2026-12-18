import type { LookupAddress } from 'node:dns'
import { lookup } from 'node:dns/promises'
import { request as httpRequest } from 'node:http'
import { request as httpsRequest } from 'node:https'
import { isIP } from 'node:net'

import { WebhookTransportError, type WebhookTransport } from '#cloud/server'
import { classifyHost, isPublicRoutableHost } from '@better-auth/core/utils/host'

import { DEADLINE_MS } from '@open-pencil/std/timing'

/**
 * The addresses a delivery may connect to: the literal itself, or every address the name resolves
 * to, each public unless the server allows private ones.
 */
async function addressesOf(hostname: string, allowPrivate: boolean): Promise<LookupAddress[]> {
  const host = classifyHost(hostname)
  if (host.literal !== 'fqdn') {
    if (!allowPrivate && host.kind !== 'public') {
      throw new WebhookTransportError('private_address', `${hostname} is not public`)
    }
    return [{ address: host.canonical, family: host.literal === 'ipv6' ? 6 : 4 }]
  }
  const found = await lookup(hostname, { all: true, order: 'verbatim' }).catch((cause: unknown) => {
    throw new WebhookTransportError('network', `${hostname} did not resolve`, { cause })
  })
  if (found.length === 0) throw new WebhookTransportError('network', `${hostname} did not resolve`)
  if (!allowPrivate && !found.every((answer) => isPublicRoutableHost(answer.address))) {
    throw new WebhookTransportError('private_address', `${hostname} is not public`)
  }
  return found
}

/**
 * How the Node runtime sends webhooks. It resolves the host once, refuses it unless every address
 * is public, and connects only to the addresses it checked, so an answer that changes in between
 * cannot point the request elsewhere; the name stays the Host and TLS identity. Redirects are not
 * followed, and the answer's body is never read.
 */
export function createNodeWebhookTransport(options: {
  allowPrivateAddresses: boolean
}): WebhookTransport {
  return {
    async send({ url: address, headers, body }) {
      const url = new URL(address)
      const hostname = url.hostname.replace(/^\[|\]$/g, '')
      const addresses = await addressesOf(hostname, options.allowPrivateAddresses)
      const [first] = addresses
      const send = url.protocol === 'https:' ? httpsRequest : httpRequest
      const signal = AbortSignal.timeout(DEADLINE_MS.slowRequest)
      return new Promise((resolve, reject) => {
        const outgoing = send(
          url,
          {
            method: 'POST',
            agent: false,
            headers: {
              ...headers,
              host: url.host,
              'content-length': new TextEncoder().encode(body).byteLength
            },
            servername: isIP(hostname) === 0 ? hostname : undefined,
            signal,
            lookup: (_hostname, lookupOptions, callback) => {
              if (lookupOptions.all) callback(null, addresses)
              else callback(null, first?.address ?? hostname, first?.family ?? 4)
            }
          },
          (response) => {
            response.resume()
            resolve({ status: response.statusCode ?? 0 })
          }
        )
        outgoing.on('error', (cause) => {
          reject(
            signal.aborted
              ? new WebhookTransportError('timeout', 'No answer in time', { cause })
              : new WebhookTransportError('network', 'The request failed', { cause })
          )
        })
        outgoing.end(body)
      })
    }
  }
}
