import { errorMessage } from '@open-pencil/std/errors'

import { rememberPhoto } from './found'
import type { StockPhotoOrientation, StockPhotoProvider } from './providers'
import type { PhotoSearchOutput } from './schema'

export interface PhotoSearch {
  query: string
  orientation?: StockPhotoOrientation
}

/** Runs each search on `provider` and keeps what it found for `placePhotos`. */
export async function searchPhotos(
  provider: StockPhotoProvider,
  searches: PhotoSearch[],
  count: number
): Promise<PhotoSearchOutput> {
  const answered = await Promise.all(
    searches.map(async ({ query, orientation }) => {
      try {
        const photos = await provider.search(query, { perPage: count, orientation })
        if (photos.length === 0) return { query, photos: [], error: `No photos for "${query}"` }
        return { query, photos: photos.map((photo) => rememberPhoto(provider, photo)) }
      } catch (error) {
        return { query, photos: [], error: errorMessage(error) }
      }
    })
  )
  return { searches: answered }
}
