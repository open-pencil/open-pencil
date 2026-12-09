import { ResourceCache } from '#core/cache/resource'

import type { StockPhotoProvider, StockPhotoResult } from './providers'
import type { StockPhoto } from './schema'

/** The most found photos kept for placing; the oldest go first. */
const MAX_FOUND_PHOTOS = 500

/**
 * Photos searches returned, by id, so placing one needs no second request to its service: a new
 * Unsplash key has 50 requests an hour. Any service works the same way, as it only searches.
 */
const found = new ResourceCache<string, { service: string; photo: StockPhotoResult }>({
  maxEntries: MAX_FOUND_PHOTOS
})

function photoId(service: string, photo: StockPhotoResult): string {
  return `${service}:${photo.sourceId}`
}

/** Keeps `photo` for placing and describes it for the agent and the chat, credit included. */
export function rememberPhoto(provider: StockPhotoProvider, photo: StockPhotoResult): StockPhoto {
  // Found again, it becomes the newest; the oldest go once there are too many.
  found.set(photoId(provider.name, photo), { service: provider.name, photo })
  return describePhoto(provider, photo)
}

/** `photo` with its id and credit, as the tools answer it. */
export function describePhoto(provider: StockPhotoProvider, photo: StockPhotoResult): StockPhoto {
  return {
    id: photoId(provider.name, photo),
    description: photo.description,
    width: photo.width,
    height: photo.height,
    thumbnailURL: photo.thumbnailURL,
    photographer: photo.photographer,
    photographerURL: photo.photographerURL,
    pageURL: photo.pageURL,
    service: { name: provider.name, label: provider.label, siteURL: provider.siteURL }
  }
}

/** A photo a search returned, and the service it came from; undefined once forgotten. */
export function foundPhoto(id: string): { service: string; photo: StockPhotoResult } | undefined {
  return found.peek(id)
}

/** Forgets every found photo, as a test starts. */
export function forgetFoundPhotos(): void {
  found.clear()
}
