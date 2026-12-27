import * as v from 'valibot'

/**
 * A photo the tools found or placed, with what its credit needs: the photographer, and the service
 * by name and site. A schema, since a chat reads it back from a tool's output to show the photos.
 */
export const stockPhotoSchema = v.object({
  /** `<service>:<photo>`, such as `unsplash:abc123`, which `place_stock_photos` takes. */
  id: v.string(),
  description: v.nullable(v.string()),
  width: v.number(),
  height: v.number(),
  /** A small copy from the service, to show the photo. */
  thumbnailURL: v.string(),
  photographer: v.string(),
  photographerURL: v.string(),
  pageURL: v.string(),
  service: v.object({ name: v.string(), label: v.string(), siteURL: v.string() })
})
export type StockPhoto = v.InferOutput<typeof stockPhotoSchema>

/** What `search_stock_photos` answers: the photos each query found, or why it found none. */
export const photoSearchOutputSchema = v.object({
  searches: v.array(
    v.object({
      query: v.string(),
      photos: v.array(stockPhotoSchema),
      error: v.optional(v.string())
    })
  )
})
export type PhotoSearchOutput = v.InferOutput<typeof photoSearchOutputSchema>

/** What became of one placement: the photo placed on the layer, or why none was. */
export const photoPlacementSchema = v.object({
  id: v.string(),
  photo: v.optional(stockPhotoSchema),
  error: v.optional(v.string())
})
export type PhotoPlacement = v.InferOutput<typeof photoPlacementSchema>

/** What `place_stock_photos` answers. */
export const photoPlacementOutputSchema = v.object({
  placed: v.number(),
  failed: v.number(),
  results: v.array(photoPlacementSchema)
})
export type PhotoPlacementOutput = v.InferOutput<typeof photoPlacementOutputSchema>
