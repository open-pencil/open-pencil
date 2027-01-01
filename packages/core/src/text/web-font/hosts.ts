import type { WebFontProviderId } from '#core/text/web-font/resolver'

/**
 * The hosts each provider is reached at: `api` for metadata and stylesheets, and `files` for font
 * files its API hosts don't serve themselves.
 */
const WEB_FONT_PROVIDER_HOSTS: Record<WebFontProviderId, { api: string[]; files: string[] }> = {
  google: { api: ['fonts.google.com', 'fonts.googleapis.com'], files: ['fonts.gstatic.com'] },
  fontsource: { api: ['api.fontsource.org'], files: ['cdn.jsdelivr.net'] },
  bunny: { api: ['fonts.bunny.net'], files: [] },
  fontshare: { api: ['api.fontshare.com'], files: ['cdn.fontshare.com'] }
}

/**
 * Only requests to these are proxied while a provider resolves; the app's other requests in that
 * window keep their own fetch.
 */
const WEB_FONT_API_HOSTS: ReadonlySet<string> = new Set(
  Object.values(WEB_FONT_PROVIDER_HOSTS).flatMap(({ api }) => api)
)

/** Every host a web font may load from, for a host app that limits where its font fetch goes. */
export const WEB_FONT_HOSTS: ReadonlySet<string> = new Set(
  Object.values(WEB_FONT_PROVIDER_HOSTS).flatMap(({ api, files }) => [...api, ...files])
)

/** Whether a provider's metadata or stylesheets are at `value`. */
export function isWebFontProviderURL(value: string): boolean {
  if (!URL.canParse(value)) return false
  const url = new URL(value)
  return url.protocol === 'https:' && WEB_FONT_API_HOSTS.has(url.hostname)
}
