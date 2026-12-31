import { CLOUD_FONTSHARE_PATH, FONTSHARE_LIST_URL, fontshareListQuerySchema } from '#cloud/contract'
import { validatedQuery } from '#cloud/server/validation'
import { Hono } from 'hono'

import { DEADLINE_MS } from '@open-pencil/std/timing'

/** Asks a font provider for its list; the global `fetch` by default. */
export type FetchFontList = (url: string, init: RequestInit) => Promise<Response>

/**
 * Fontshare's list of families, for editors in a browser, which its API keeps from reading it. The
 * address asked is fixed and nothing of the visitor's request goes along, so the route reaches
 * nothing else. The answer passes through unread, and browsers keep it for a day.
 */
export function createFontRoutes(fetchList: FetchFontList = (url, init) => fetch(url, init)) {
  return new Hono().get(
    CLOUD_FONTSHARE_PATH,
    validatedQuery(fontshareListQuerySchema),
    async (context) => {
      const { offset, limit } = context.req.valid('query')
      const list = await fetchList(`${FONTSHARE_LIST_URL}?offset=${offset}&limit=${limit}`, {
        // Workers can't refuse redirects with `error`; an answer that is one counts as a failure.
        redirect: 'manual',
        signal: AbortSignal.timeout(DEADLINE_MS.slowRequest)
      }).catch(() => null)
      if (!list?.ok || !list.body) {
        await list?.body?.cancel()
        return context.json({ error: { code: 'provider_unavailable' as const } }, 502)
      }
      context.header('Cache-Control', 'public, max-age=86400')
      context.header('Content-Type', 'application/json; charset=utf-8')
      context.header('X-Content-Type-Options', 'nosniff')
      context.header('Content-Security-Policy', "default-src 'none'; sandbox")
      context.header('Cross-Origin-Resource-Policy', 'cross-origin')
      return context.body(list.body)
    }
  )
}
