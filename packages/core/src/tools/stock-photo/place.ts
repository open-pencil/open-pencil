import { errorMessage } from '@open-pencil/std/errors'

import type { FigmaAPI } from '#core/figma-api'
import { graphOf } from '#core/figma-api/graph'
import { storeImage } from '#core/figma-api/images'
import { imageTarget } from '#core/tools/image-target'

import { describePhoto, foundPhoto } from './found'
import { getStockPhotoProvider, type StockPhotoProvider, type StockPhotoResult } from './providers'
import type { PhotoPlacement } from './schema'

export interface PhotoRequest {
  /** The layer to fill. */
  id: string
  /** A photo id a search returned. */
  photo: string
}

type Download = {
  request: PhotoRequest
  provider: StockPhotoProvider
  photo: StockPhotoResult
  bytes: Uint8Array
}

/** Downloads the photo `request` names at the size its layer needs, writing nothing. */
async function downloadPhoto(
  figma: FigmaAPI,
  request: PhotoRequest
): Promise<Download | PhotoPlacement> {
  const found = foundPhoto(request.photo)
  if (!found) {
    return {
      id: request.id,
      error: `Unknown photo "${request.photo}": search_stock_photos first and pass an id it returned`
    }
  }
  const provider = getStockPhotoProvider(found.service)
  if (!provider) return { id: request.id, error: `No ${found.service} key to place its photo` }
  const target = imageTarget(figma, request.id)
  if ('failed' in target) return target.failed
  const { node } = target
  const { photo } = found
  try {
    const response = await fetch(photo.imageURL(Math.max(node.width, node.height)))
    if (!response.ok) return { id: request.id, error: `Download ${response.status}` }
    return { request, provider, photo, bytes: new Uint8Array(await response.arrayBuffer()) }
  } catch (err) {
    return { id: request.id, error: `Download: ${errorMessage(err)}` }
  }
}

/**
 * Downloads each photo, then fills each layer with its own, and tells each service its photo was
 * used where it asks to be told. The downloads run outside the edit (`SceneGraph.waitOutsideEdit`),
 * so all its writes come together after them.
 */
export async function placePhotos(
  figma: FigmaAPI,
  requests: PhotoRequest[]
): Promise<PhotoPlacement[]> {
  const downloads = await graphOf(figma).waitOutsideEdit(
    Promise.all(requests.map((request) => downloadPhoto(figma, request)))
  )
  const placed: Download[] = []
  const results = downloads.map((download): PhotoPlacement => {
    if (!('bytes' in download)) return download
    const { request, provider, photo, bytes } = download
    // Someone else may have removed or changed the target while the photo downloaded.
    const target = imageTarget(figma, request.id)
    if ('failed' in target) return target.failed
    const { node } = target
    try {
      node.fills = [
        { type: 'IMAGE', imageHash: storeImage(graphOf(figma), bytes), scaleMode: 'FILL' }
      ]
    } catch (error) {
      // One target that refuses its photo, such as a library's, leaves the others theirs.
      return { id: request.id, error: errorMessage(error) }
    }
    placed.push(download)
    return { id: node.id, photo: describePhoto(provider, photo) }
  })
  // A missed report does not undo the photo the document already shows.
  await graphOf(figma).waitOutsideEdit(
    Promise.allSettled(placed.map(async ({ provider, photo }) => provider.reportUse?.(photo)))
  )
  return results
}
