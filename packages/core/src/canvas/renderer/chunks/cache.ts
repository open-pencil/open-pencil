import type { SkPicture } from '@open-pencil/canvaskit'
import type { SceneGraph } from '@open-pencil/scene-graph'

import {
  recordSamplingDetail,
  samplesAlikeAt,
  type SamplingDetailRange
} from '#core/canvas/images/sampling'
import type { SkiaRenderer } from '#core/canvas/renderer/skia'

import type { RenderChunk } from './index'
import { recordRenderChunk } from './record'

interface CachedChunkPicture {
  picture: SkPicture
  fontGeneration: number
  /** The detail the picture's image previews were chosen for; none when it drew no preview. */
  previewDetail: number | null
  /** The details at which its images sample as they were recorded. */
  samplingDetail: SamplingDetailRange
}

/** Read after recording, through a call, so the flag reset before it is not taken as final. */
function drewPreviews(renderer: Pick<SkiaRenderer, 'images'>): boolean {
  return renderer.images.previewsDrawn
}

export class RenderChunkPictureCache {
  private readonly entries = new Map<string, CachedChunkPicture>()

  /**
   * A picture holds for the renderer's fonts, and, when it drew image previews, for a detail no
   * finer than it was recorded at: a tile two levels in asks for sharper previews than one
   * recorded at a page's fit zoom, and gets them recorded again. It holds only at details its
   * images sample alike at, since an image scaled up past its own pixels turns sharp.
   */
  private current(renderer: SkiaRenderer, cached: CachedChunkPicture | undefined): boolean {
    return (
      cached !== undefined &&
      cached.fontGeneration === renderer.fontGeneration &&
      (cached.previewDetail === null || cached.previewDetail >= renderer.images.detailScale) &&
      samplesAlikeAt(cached.samplingDetail, renderer.images.detailScale)
    )
  }

  get(renderer: SkiaRenderer, graph: SceneGraph, chunk: RenderChunk): SkPicture {
    const cached = this.entries.get(chunk.id)
    if (cached && this.current(renderer, cached)) return cached.picture
    cached?.picture.delete()
    this.entries.delete(chunk.id)
    renderer.images.previewsDrawn = false
    const { value: recorded, detail } = recordSamplingDetail(renderer, () =>
      recordRenderChunk(renderer, graph, chunk)
    )
    this.entries.set(chunk.id, {
      picture: recorded.picture,
      fontGeneration: renderer.fontGeneration,
      previewDetail: drewPreviews(renderer) ? renderer.images.detailScale : null,
      samplingDetail: detail
    })
    return recorded.picture
  }

  /** Whether `chunk`'s picture is recorded for the renderer's current fonts and detail. */
  has(renderer: SkiaRenderer, chunk: RenderChunk): boolean {
    return this.current(renderer, this.entries.get(chunk.id))
  }

  invalidate(chunkId: string): void {
    const entry = this.entries.get(chunkId)
    entry?.picture.delete()
    this.entries.delete(chunkId)
  }

  clear(): void {
    for (const entry of this.entries.values()) entry.picture.delete()
    this.entries.clear()
  }

  size(): number {
    return this.entries.size
  }
}
