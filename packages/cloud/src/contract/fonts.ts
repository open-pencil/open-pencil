import * as v from 'valibot'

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

/** The page of Fontshare's list to answer with, named as its API names it. */
export const fontshareListQuerySchema = v.object({
  offset: v.optional(countSchema(0, FONTSHARE_MAX_OFFSET), '0'),
  limit: v.optional(countSchema(1, FONTSHARE_MAX_PAGE_SIZE), String(FONTSHARE_MAX_PAGE_SIZE))
})

/** A list the server fetches for browsers: where it answers, and the one address it asks. */
interface CloudFontList {
  path: `/api/fonts/${string}`
  /** The provider's address, with the query it is always asked with. */
  url: string
}

/**
 * The font providers' lists that browsers keep pages from reading, since the providers allow only
 * their own. The stylesheets and font files these lead to answer every page.
 */
export const CLOUD_FONT_LISTS = {
  fontshare: { path: '/api/fonts/fontshare', url: 'https://api.fontshare.com/v2/fonts' },
  google: { path: '/api/fonts/google', url: 'https://fonts.google.com/metadata/fonts' },
  googleIcons: {
    path: '/api/fonts/google-icons',
    url: 'https://fonts.google.com/metadata/icons?key=material_symbols&incomplete=true'
  }
} as const satisfies Record<string, CloudFontList>

export type CloudFontListId = keyof typeof CLOUD_FONT_LISTS

const FONT_LISTS: readonly CloudFontList[] = Object.values(CLOUD_FONT_LISTS)

/** Whether the server answers with a font provider's list at `path`. */
export function isCloudFontListPath(path: string): boolean {
  return FONT_LISTS.some((list) => list.path === path)
}

/**
 * Where the Cloud server at `serverURL` answers a font provider's request that browsers keep pages
 * from making themselves, or null when a page can make it.
 */
export function cloudFontListURL(serverURL: string, url: string): string | null {
  const asked = new URL(url)
  const list = FONT_LISTS.find((entry) => {
    const { origin, pathname } = new URL(entry.url)
    return asked.origin === origin && asked.pathname === pathname
  })
  return list ? new URL(`${list.path}${asked.search}`, serverURL).href : null
}
