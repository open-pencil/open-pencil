/**
 * The address a person typed, as a web address: one without a scheme, such as `example.com`, is
 * taken as `https:`. Null for anything that is not an `http:` or `https:` address.
 */
export function parseWebAddress(text: string): URL | null {
  const trimmed = text.trim()
  if (!trimmed) return null
  // `example.com:8443/page` names a port, not a scheme, so it gets one too.
  const hasScheme = /^[a-z][a-z\d+.-]*:(?!\d+(?:[/?#]|$))/i.test(trimmed)
  const withScheme = hasScheme ? trimmed : `https://${trimmed}`
  if (!URL.canParse(withScheme)) return null
  const url = new URL(withScheme)
  return url.protocol === 'http:' || url.protocol === 'https:' ? url : null
}
