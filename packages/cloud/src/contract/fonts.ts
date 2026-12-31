import * as v from 'valibot'

/** Where the server answers with Fontshare's list of families, for pages on any origin. */
export const CLOUD_FONTSHARE_PATH = '/api/fonts/fontshare'

/**
 * Fontshare's list of families. Its API lets only Fontshare's own pages and local development read
 * it; the stylesheets and font files it leads to answer every page.
 */
export const FONTSHARE_LIST_URL = 'https://api.fontshare.com/v2/fonts'

/** Most families Fontshare lists in one page. */
const FONTSHARE_MAX_PAGE_SIZE = 100
/** Far past the end of the list, so made-up offsets stay few. */
const FONTSHARE_MAX_OFFSET = 10_000

const countSchema = (minimum: number, maximum: number) =>
  v.pipe(
    v.string(),
    v.regex(/^\d+$/),
    v.transform(Number),
    v.minValue(minimum),
    v.maxValue(maximum)
  )

/** The page of the list to answer with, named as Fontshare's API names it. */
export const fontshareListQuerySchema = v.object({
  offset: v.optional(countSchema(0, FONTSHARE_MAX_OFFSET), '0'),
  limit: v.optional(countSchema(1, FONTSHARE_MAX_PAGE_SIZE), String(FONTSHARE_MAX_PAGE_SIZE))
})
export type FontshareListQuery = v.InferOutput<typeof fontshareListQuerySchema>

/**
 * Where the Cloud server at `serverURL` answers a font provider's request that browsers keep pages
 * from making themselves, or null when a page can make it.
 */
export function cloudFontListURL(serverURL: string, url: string): string | null {
  const { origin, pathname, search } = new URL(url)
  if (`${origin}${pathname}` !== FONTSHARE_LIST_URL) return null
  return new URL(`${CLOUD_FONTSHARE_PATH}${search}`, serverURL).href
}
