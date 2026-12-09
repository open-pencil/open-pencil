import { hasProtocol } from 'ufo'

/**
 * The address a person typed, as a web address: one without a scheme, such as `example.com` or
 * `localhost:3000`, is taken as `https:`. Null for anything that is not an `http:` or `https:`
 * address, or that carries a user name or password, which `fetch` refuses.
 */
export function parseWebAddress(text: string): URL | null {
  const trimmed = text.trim()
  if (!trimmed) return null
  // Only `scheme://` counts as a scheme, so `example.com:8443/page` is a host with a port.
  const withScheme = hasProtocol(trimmed, { strict: true }) ? trimmed : `https://${trimmed}`
  if (!URL.canParse(withScheme)) return null
  const url = new URL(withScheme)
  if (url.protocol !== 'http:' && url.protocol !== 'https:') return null
  // `mailto:someone@example.com` reads as a login to example.com once given a scheme.
  return url.username || url.password ? null : url
}
