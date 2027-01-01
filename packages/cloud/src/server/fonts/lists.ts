import { CLOUD_FONT_LISTS, type CloudFontListId } from '#cloud/contract'
import * as v from 'valibot'

import { DAY_MS, DEADLINE_MS } from '@open-pencil/std/timing'

/** Asks a font provider for its list. */
export type FetchFontList = (url: string, init: RequestInit) => Promise<Response>
/** A provider's list as the server answers with it, or null when the provider gives none. */
export type ReadFontList = (
  id: CloudFontListId,
  query: Record<string, number>
) => Promise<string | null>

/** Lists kept at once: each of Google's, and more pages than Fontshare has. */
const MAX_KEPT_LISTS = 8

const parsedList = <Entries extends v.ObjectEntries>(entries: Entries) =>
  v.pipe(v.string(), v.parseJson(), v.object(entries))

const fontshareListSchema = parsedList({ fonts: v.array(v.unknown()) })
const googleListSchema = parsedList({ familyMetadataList: v.array(v.unknown()) })
const iconFamiliesSchema = parsedList({ families: v.array(v.string()) })

/**
 * Google's icon list without its icons: megabytes nobody reads, beside the few families fonts are
 * found by. Its first line, which keeps the answer from running as a script, stays as readers skip it.
 */
function iconFamilies(text: string): string | null {
  const start = text.indexOf('\n') + 1
  const list = v.safeParse(iconFamiliesSchema, text.slice(start))
  return list.success ? text.slice(0, start) + JSON.stringify(list.output) : null
}

/** What to answer with for a provider's text, or null when it is no list, such as an error page. */
const LIST_ANSWERS: Record<CloudFontListId, (text: string) => string | null> = {
  fontshare: (text) => (v.is(fontshareListSchema, text) ? text : null),
  google: (text) => (v.is(googleListSchema, text) ? text : null),
  googleIcons: iconFamilies
}

/**
 * Reads the providers' lists and keeps each for a day, so visitors share one request. Only whole
 * answers are kept, never one on its way: Workers can't wait for a request another visitor made.
 */
export function createFontListReader(
  fetchList: FetchFontList = (url, init) => fetch(url, init)
): ReadFontList {
  const kept = new Map<string, { text: string; expiresAt: number }>()
  return async (id, query) => {
    const url = new URL(CLOUD_FONT_LISTS[id].url)
    for (const [name, value] of Object.entries(query)) url.searchParams.set(name, String(value))
    const { href } = url
    const known = kept.get(href)
    if (known && known.expiresAt > Date.now()) return known.text

    try {
      const response = await fetchList(href, {
        // Workers can't refuse redirects with `error`; an answer that is one counts as a failure.
        redirect: 'manual',
        signal: AbortSignal.timeout(DEADLINE_MS.slowRequest)
      })
      if (!response.ok) {
        await response.body?.cancel()
        return null
      }
      const text = LIST_ANSWERS[id](await response.text())
      if (text === null) return null
      kept.delete(href)
      const [oldest] = kept.keys()
      if (oldest !== undefined && kept.size >= MAX_KEPT_LISTS) kept.delete(oldest)
      kept.set(href, { text, expiresAt: Date.now() + DAY_MS })
      return text
    } catch {
      return null
    }
  }
}
