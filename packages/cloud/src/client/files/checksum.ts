import { sha256 } from '@noble/hashes/sha2.js'
import { fromUint8Array } from 'js-base64'

/**
 * The SHA-256 of `bytes`, in Base64, as Cloud checks an upload against it. The browser's own
 * hashing runs off the main thread, where a large file would freeze the page; a page served over
 * plain HTTP has none, and hashes here.
 */
export async function cloudChecksum(bytes: Uint8Array): Promise<string> {
  const subtle = (globalThis.crypto as Partial<Crypto> | undefined)?.subtle
  if (!subtle) return fromUint8Array(sha256(bytes))
  return fromUint8Array(new Uint8Array(await subtle.digest('SHA-256', new Uint8Array(bytes))))
}
