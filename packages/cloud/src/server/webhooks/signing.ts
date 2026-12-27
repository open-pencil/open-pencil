import { WEBHOOK_SECRET_PREFIX } from '#cloud/contract'
import { hmac } from '@noble/hashes/hmac.js'
import { sha256 } from '@noble/hashes/sha2.js'
import { utf8ToBytes } from '@noble/hashes/utils.js'
import { fromUint8Array, isValid, toUint8Array } from 'js-base64'

/** How many random bytes a secret holds; Standard Webhooks asks for 24 to 64. */
const SECRET_BYTES = 32

/** A new signing secret, `whsec_` and Base64, as Standard Webhooks spells one. */
export function createWebhookSecret(): string {
  return `${WEBHOOK_SECRET_PREFIX}${fromUint8Array(crypto.getRandomValues(new Uint8Array(SECRET_BYTES)))}`
}

/** The key a secret signs with: the bytes its Base64 after `whsec_` stands for. */
function secretKey(secret: string): Uint8Array {
  const encoded = secret.startsWith(WEBHOOK_SECRET_PREFIX)
    ? secret.slice(WEBHOOK_SECRET_PREFIX.length)
    : ''
  if (!isValid(encoded)) throw new Error('A webhook secret is not Base64 after whsec_')
  return toUint8Array(encoded)
}

export interface WebhookSignatureInput {
  /** The event's ID, sent as `webhook-id`. */
  id: string
  /** When this attempt is sent, in whole seconds since the epoch, sent as `webhook-timestamp`. */
  timestamp: number
  /** The request body exactly as it is sent. */
  body: string
}

/**
 * The `webhook-signature` header: `v1,` and the Base64 HMAC-SHA256 of `<id>.<timestamp>.<body>`
 * under each secret, separated by spaces, so a receiver still holding the secret a rotation
 * replaced finds a signature it can check.
 */
export function signWebhook(input: WebhookSignatureInput, secrets: readonly string[]): string {
  const signed = utf8ToBytes(`${input.id}.${input.timestamp}.${input.body}`)
  return secrets
    .map((secret) => `v1,${fromUint8Array(hmac(sha256, secretKey(secret), signed))}`)
    .join(' ')
}

/** The headers that carry a delivery's ID, time, and signatures. */
export function webhookHeaders(
  input: WebhookSignatureInput,
  secrets: readonly string[]
): Record<string, string> {
  return {
    'content-type': 'application/json',
    'webhook-id': input.id,
    'webhook-timestamp': String(input.timestamp),
    'webhook-signature': signWebhook(input, secrets)
  }
}
