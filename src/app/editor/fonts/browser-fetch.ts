import { cloudFontListURL } from '@open-pencil/cloud/contract'
import { WEB_FONT_HOSTS } from '@open-pencil/core/text'

import type { FetchFunction } from '@/app/http/types'
import { IS_CLOUD_SITE, OFFICIAL_CLOUD_URL } from '@/constants'

const MAX_WEB_FONT_RESPONSE_BYTES = 8 * 1024 * 1024

/**
 * The web fonts' fetch in a browser. A list its provider keeps other sites' pages from reading is
 * asked of the Cloud server at `cloudURL`; without one, the request goes to the provider as is.
 */
export function createBrowserWebFontFetch(
  nativeFetch: typeof globalThis.fetch,
  origin = typeof process === 'undefined' ? globalThis.location.origin : '',
  cloudURL: string | null = null
): FetchFunction {
  return async (input, init) => {
    const request = new Request(input, init)
    const url = new URL(request.url)
    if (url.origin === origin) return nativeFetch(request)
    if (url.protocol !== 'https:' || !WEB_FONT_HOSTS.has(url.hostname)) {
      throw new Error(`Unsupported web font host: ${url.hostname}`)
    }

    const listURL = cloudURL && cloudFontListURL(cloudURL, request.url)
    const response = await nativeFetch(
      listURL ? new Request(listURL, { signal: request.signal, credentials: 'omit' }) : request
    )
    const contentLength = Number(response.headers.get('content-length') ?? 0)
    if (contentLength > MAX_WEB_FONT_RESPONSE_BYTES) {
      throw new Error('Web font response exceeds the size limit')
    }
    const bytes = await response.arrayBuffer()
    if (bytes.byteLength > MAX_WEB_FONT_RESPONSE_BYTES) {
      throw new Error('Web font response exceeds the size limit')
    }
    const bounded = new Response(bytes, {
      status: response.status,
      statusText: response.statusText,
      headers: response.headers
    })
    Object.defineProperty(bounded, 'url', { value: response.url })
    return bounded
  }
}

const pageOrigin = typeof process === 'undefined' ? globalThis.location.origin : ''

/** The Cloud server that lists fonts for this page: the one serving it, or the official one. */
function fontListServer(): string | null {
  if (typeof __OPENPENCIL_CLOUD__ !== 'boolean' || !__OPENPENCIL_CLOUD__) return null
  return IS_CLOUD_SITE ? pageOrigin : OFFICIAL_CLOUD_URL
}

export const browserWebFontFetch = createBrowserWebFontFetch(
  globalThis.fetch.bind(globalThis),
  pageOrigin,
  fontListServer()
)
