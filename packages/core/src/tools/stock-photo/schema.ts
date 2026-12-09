import * as v from 'valibot'

/** One layer to fill: its id, what to search for, and which result and shape to take. */
export const photoRequestSchema = v.object({
  id: v.string(),
  query: v.pipe(v.string(), v.trim(), v.nonEmpty()),
  index: v.optional(v.pipe(v.number(), v.integer(), v.minValue(0))),
  orientation: v.optional(v.picklist(['landscape', 'portrait', 'square']))
})
export type PhotoRequest = v.InferOutput<typeof photoRequestSchema>

/**
 * What became of one request: the photo placed, with the links its credit needs, or why none was.
 * A schema, since a chat reads it back from a tool's output to show the credits.
 */
export const photoResultSchema = v.object({
  id: v.string(),
  photo: v.optional(
    v.object({
      sourceId: v.string(),
      photographer: v.string(),
      photographerURL: v.string(),
      pageURL: v.string(),
      /** A small copy from the service, to show what was placed. */
      thumbnailURL: v.string(),
      width: v.number(),
      height: v.number(),
      provider: v.string()
    })
  ),
  error: v.optional(v.string())
})
export type PhotoResult = v.InferOutput<typeof photoResultSchema>

/** What `search_stock_photos` answers once it ran, credits included. */
export const stockPhotoOutputSchema = v.object({
  applied: v.number(),
  failed: v.number(),
  provider: v.string(),
  results: v.array(photoResultSchema)
})
export type StockPhotoOutput = v.InferOutput<typeof stockPhotoOutputSchema>
