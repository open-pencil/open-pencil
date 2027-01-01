import { CLOUD_FONT_LISTS, fontshareListQuerySchema, type CloudFontListId } from '#cloud/contract'
import { createFontListReader, type ReadFontList } from '#cloud/server/fonts/lists'
import { validatedQuery } from '#cloud/server/validation'
import { Hono, type Context } from 'hono'

/** Shared by every app this process makes, as Workers makes one for each request. */
const readSharedFontList = createFontListReader()

/**
 * Font providers' lists of families, for editors in a browser, which the providers keep from
 * reading them. The addresses asked are fixed and nothing of the visitor's request goes along, so
 * the routes reach nothing else. Browsers keep an answer for a day.
 */
export function createFontRoutes(readList: ReadFontList = readSharedFontList) {
  const answer = async (
    context: Context,
    id: CloudFontListId,
    query: Record<string, number> = {}
  ) => {
    const list = await readList(id, query)
    if (list === null) {
      return context.json({ error: { code: 'provider_unavailable' as const } }, 502)
    }
    context.header('Cache-Control', 'public, max-age=86400')
    context.header('Content-Type', 'application/json; charset=utf-8')
    context.header('X-Content-Type-Options', 'nosniff')
    context.header('Content-Security-Policy', "default-src 'none'; sandbox")
    context.header('Cross-Origin-Resource-Policy', 'cross-origin')
    return context.body(list)
  }
  const { fontshare, google, googleIcons } = CLOUD_FONT_LISTS
  return new Hono()
    .get(fontshare.path, validatedQuery(fontshareListQuerySchema), (context) =>
      answer(context, 'fontshare', context.req.valid('query'))
    )
    .get(google.path, (context) => answer(context, 'google'))
    .get(googleIcons.path, (context) => answer(context, 'googleIcons'))
}
