import * as v from 'valibot'

import { defineTool, nodeIdInputSchema } from './schema'
import { placePhotos } from './stock-photo/place'
import { getActiveProvider } from './stock-photo/providers'
import type { PhotoPlacementOutput } from './stock-photo/schema'
import { searchPhotos } from './stock-photo/search'

export { forgetFoundPhotos } from './stock-photo/found'
export { placePhotos, type PhotoRequest } from './stock-photo/place'
export {
  photoPlacementOutputSchema,
  photoSearchOutputSchema,
  stockPhotoSchema,
  type PhotoPlacement,
  type PhotoPlacementOutput,
  type PhotoSearchOutput,
  type StockPhoto
} from './stock-photo/schema'
export { searchPhotos, type PhotoSearch } from './stock-photo/search'
export { setPexelsAPIKey, setUnsplashAccessKey } from './stock-photo/providers'

/** The most searches one call runs, and the most photos each returns. */
export const MAX_PHOTO_SEARCHES = 10
export const MAX_PHOTOS_PER_SEARCH = 10
const DEFAULT_PHOTOS_PER_SEARCH = 5

export const stockPhotoSearch = defineTool({
  name: 'search_stock_photos',
  description:
    'Search the stock photo service the user has a key for. Returns photos for each query with ' +
    'an id, a description, and their size, and changes nothing: pick the photo that fits each ' +
    `layer and pass its id to place_stock_photos. Batch up to ${MAX_PHOTO_SEARCHES} queries a call.`,
  execution: { kind: 'async', mutation: 'none' },
  // A page's WebMCP gets document tools only; a search spends the person's hourly requests.
  exposure: { webmcp: false },
  capabilities: ['network:access'],
  input: v.strictObject({
    searches: v.pipe(
      v.array(
        v.strictObject({
          query: v.pipe(
            v.string(),
            v.regex(/\S/),
            v.description('What the photo shows, in descriptive English')
          ),
          orientation: v.optional(
            v.pipe(
              v.picklist(['landscape', 'portrait', 'square']),
              v.description('The shape of the layer it is for')
            )
          )
        })
      ),
      v.minLength(1),
      v.maxLength(MAX_PHOTO_SEARCHES),
      v.description('One search per subject, such as [{"query":"mountain sunset"}]')
    ),
    count: v.optional(
      v.pipe(
        v.number(),
        v.integer(),
        v.minValue(1),
        v.maxValue(MAX_PHOTOS_PER_SEARCH),
        v.description('Photos each search returns')
      ),
      DEFAULT_PHOTOS_PER_SEARCH
    )
  }),
  execute: async (_figma, { searches, count }) => {
    const provider = getActiveProvider()
    if (!provider) {
      return {
        error: `No stock photo service has a key. Ask the user to add a Pexels or Unsplash key: Insert photo in the toolbar asks for one.`
      }
    }
    return searchPhotos(provider, searches, count)
  }
})

export const stockPhotoPlace = defineTool({
  name: 'place_stock_photos',
  description:
    'Fill leaf image placeholders or closed area geometry with photos search_stock_photos ' +
    'found, each sized for its layer. Containers with content, text, lines, and structural ' +
    'nodes are rejected.',
  execution: { kind: 'async', mutation: 'document' },
  // It places only what a search found, and searching is not offered to a page's WebMCP.
  exposure: { webmcp: false },
  capabilities: ['document:write', 'network:access'],
  input: v.strictObject({
    placements: v.pipe(
      v.array(
        v.strictObject({
          id: nodeIdInputSchema,
          photo: v.pipe(v.string(), v.description('A photo id search_stock_photos returned'))
        })
      ),
      v.minLength(1),
      v.description('Which photo fills which layer, such as [{"id":"0:5","photo":"unsplash:abc"}]')
    )
  }),
  execute: async (figma, { placements }) => {
    const results = await placePhotos(figma, placements)
    const placed = results.filter((result) => result.photo).length
    const output: PhotoPlacementOutput = { placed, failed: results.length - placed, results }
    return output
  }
})
