import { classifyHost } from '@better-auth/core/utils/host'

/** One delivery as a runtime sends it: a POST of `body` with `headers`, redirects not followed. */
export type WebhookRequest = { url: string; headers: Record<string, string>; body: string }

/** Why a delivery got no answer, as its delivery records it. */
export type WebhookTransportErrorCode =
  | 'timeout'
  | 'private_address'
  | 'network'
  | 'invalid_address'

export class WebhookTransportError extends Error {
  override readonly name = 'WebhookTransportError'

  constructor(
    readonly code: WebhookTransportErrorCode,
    message: string,
    options?: ErrorOptions
  ) {
    super(message, options)
  }
}

/**
 * How a runtime sends deliveries. It answers with the response's status alone, never reads its
 * body, refuses an address that is not public unless the server allows private ones, and gives
 * up after `DEADLINE_MS.slowRequest`.
 */
export interface WebhookTransport {
  send(request: WebhookRequest): Promise<{ status: number }>
}

/**
 * Whether the server takes `value` as an endpoint's address: HTTPS without credentials, and, for
 * an address written as an IP, a public one; a server that allows private addresses also takes
 * plain HTTP and any address. Without `allowIP`, as where a runtime reaches hosts by name alone,
 * it takes no IP at all. Names are checked again when a delivery resolves them.
 */
export function webhookAddressRefusal(
  value: string,
  { allowPrivate, allowIP }: { allowPrivate: boolean; allowIP: boolean }
): string | null {
  let url: URL
  try {
    url = new URL(value)
  } catch {
    return 'not_a_url'
  }
  if (url.username || url.password) return 'credentials'
  if (url.protocol !== 'https:' && !(allowPrivate && url.protocol === 'http:')) return 'not_https'
  const host = classifyHost(url.hostname)
  if (!allowIP && host.literal !== 'fqdn') return 'ip_address'
  if (allowPrivate) return null
  // An IP that is not public, `localhost`, and cloud metadata names alike.
  return host.kind === 'public' ? null : 'private_address'
}
