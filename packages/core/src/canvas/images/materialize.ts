import type { Image } from '@open-pencil/canvaskit'
import type { SceneGraph } from '@open-pencil/scene-graph'

import type { SkiaRenderer } from '#core/canvas/renderer/skia'

function previewHashOf(key: string): string {
  return key.slice(0, key.indexOf(':preview:'))
}

/**
 * Materializes at most one demanded preview into a CanvasKit image for the coming frame. Decoding
 * encoded bytes is synchronous in CanvasKit, so keeping the work here and taking one level at a
 * time prevents a paint call from doing an unbounded amount of it while drawing tiles.
 */
export function materializeImagePreview(r: SkiaRenderer, graph: SceneGraph): boolean {
  const next = r.images.previews.nextReady(
    graph,
    (key) => r.images.cache.has(key) || r.images.rejectedPreviewKeys.has(key)
  )
  if (!next) return false

  const encoded = r.ck.MakeImageFromEncoded(next.preview.bytes)
  if (!encoded) {
    r.images.rejectedPreviewKeys.add(next.key)
    return false
  }
  let image: Image
  try {
    image = encoded.makeCopyWithDefaultMipmaps()
  } finally {
    encoded.delete()
  }
  if (!r.images.cache.set(next.key, image)) {
    image.delete()
    r.images.rejectedPreviewKeys.add(next.key)
    return false
  }

  r.images.decodedPreviewHashes.add(next.hash)
  r.images.decodedPreviewKeys.add(next.key)
  r.images.encodedPreviewKeys.delete(next.key)
  const hash = previewHashOf(next.key)
  if (![...r.images.encodedPreviewKeys].some((key) => previewHashOf(key) === hash)) {
    r.images.encodedPreviewHashes.delete(hash)
  }
  return true
}
