import type { StockPhotoProvider, StockPhotoResult } from './providers'
import type { StockPhoto } from './schema'

/** The most found photos kept for placing; the oldest go first. */
const MAX_FOUND_PHOTOS = 500

/**
 * Photos searches returned, by id, so placing one needs no second request to its service: a new
 * Unsplash key has 50 requests an hour. Any service works the same way, as it only searches.
 */
const found = new Map<string, { service: string; photo: StockPhotoResult }>()

function photoId(service: string, photo: StockPhotoResult): string {
  return `${service}:${photo.sourceId}`
}

/** Keeps `photo` for placing and describes it for the agent and the chat, credit included. */
export function rememberPhoto(provider: StockPhotoProvider, photo: StockPhotoResult): StockPhoto {
  const id = photoId(provider.name, photo)
  // Found again, it becomes the newest.
  found.delete(id)
  found.set(id, { service: provider.name, photo })
  if (found.size > MAX_FOUND_PHOTOS) {
    const oldest = found.keys().next().value
    if (oldest !== undefined) found.delete(oldest)
  }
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
  return found.get(id)
}

/** Forgets every found photo, as a test starts. */
export function forgetFoundPhotos(): void {
  found.clear()
}
