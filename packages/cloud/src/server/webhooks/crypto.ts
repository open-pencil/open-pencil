import { hkdf } from '@noble/hashes/hkdf.js'
import { sha256 } from '@noble/hashes/sha2.js'
import { utf8ToBytes } from '@noble/hashes/utils.js'
import { compactDecrypt, CompactEncrypt } from 'jose'

const WEBHOOK_SALT = utf8ToBytes('openpencil-cloud-webhooks')
const HEADER = { alg: 'dir', enc: 'A256GCM' } as const
const encoder = new TextEncoder()
const decoder = new TextDecoder()

/**
 * What an endpoint's encrypted values are: its signing secrets, and the bodies waiting for it.
 * Each has its own key, derived from the server's secret and the endpoint, so one endpoint's key
 * opens nothing of another's; a body's key does not name its delivery, since a pending
 * `document.changed` takes a newer body in place.
 */
type Purpose = 'secret' | 'payload'

function key(serverSecret: string, endpointId: string, purpose: Purpose): Uint8Array {
  return hkdf(
    sha256,
    utf8ToBytes(serverSecret),
    WEBHOOK_SALT,
    encoder.encode(`openpencil-cloud-webhook:${purpose}:${endpointId}`),
    32
  )
}

export function encryptWebhookValue(
  serverSecret: string,
  endpointId: string,
  purpose: Purpose,
  value: string
): Promise<string> {
  return new CompactEncrypt(encoder.encode(value))
    .setProtectedHeader(HEADER)
    .encrypt(key(serverSecret, endpointId, purpose))
}

export async function decryptWebhookValue(
  serverSecret: string,
  endpointId: string,
  purpose: Purpose,
  value: string
): Promise<string> {
  const { plaintext, protectedHeader } = await compactDecrypt(
    value,
    key(serverSecret, endpointId, purpose)
  )
  if (protectedHeader.alg !== HEADER.alg || protectedHeader.enc !== HEADER.enc) {
    throw new Error('Unsupported webhook encryption')
  }
  return decoder.decode(plaintext)
}
