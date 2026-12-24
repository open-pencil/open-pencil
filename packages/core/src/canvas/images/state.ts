import type { Canvas, Image, Surface } from '@open-pencil/canvaskit'
import type { SceneGraph } from '@open-pencil/scene-graph'
import type { Mat3 } from '@open-pencil/scene-graph/matrix'

import type { ResourceCache } from '#core/cache/resource'

import type { SourceScan } from './baked'
import { createImageCache } from './cache'
import { ImagePreviewCache } from './previews'
import { EVERY_DETAIL, type SamplingDetailRange } from './sampling'

/** A raster export drawn finer than its pixels, and where world space lands on those pixels. */
export interface SupersampledOutput {
  readonly outputFromWorld: Mat3
  /** Pixels drawn per output pixel, which the export averages down. */
  readonly renderScale: number
}

export interface ExportTarget {
  readonly canvas: Canvas
  readonly rasterPixelsPerDeviceUnit: number
}

export interface ExportSource {
  readonly width: number
  readonly height: number
  readonly bakesExactly: boolean
  distinctColors: number | null
}

export interface ExportImages {
  readonly adjusted: ResourceCache<string, Image>
  readonly unbakeable: Set<string>
  readonly sources: Map<string, ExportSource>
  readonly scans: ResourceCache<string, SourceScan>
  target: ExportTarget | null
}

/** The images a renderer holds decoded, live, or as previews, and what they were drawn for. */
export interface RendererImages {
  cache: ReturnType<typeof createImageCache<Image>>
  /**
   * Images drawn in place of stored ones while they play, such as a shader's live frames, each
   * with the surface whose GL context holds its texture and the layers that play it: a copy of a
   * layer shares its shader's image, and may stand still while the other plays.
   */
  readonly live: Map<
    string,
    { readonly image: Image; surface: Surface; nodeIds: ReadonlySet<string> }
  >
  /** The document and page whose images the cache and previews hold. */
  memoryGraph: SceneGraph | null
  memoryPage: string | null
  onPreviewReady: ((hash: string) => void) | null
  readonly previews: ImagePreviewCache
  /**
   * Device pixels per world unit the drawing in progress is for: the viewport's scale in a frame,
   * a tile's level while it records. Image previews are chosen at this detail, so a picture that
   * drew them is recorded again when a finer tile asks for more.
   */
  detailScale: number
  /** Whether the drawing in progress drew an image preview; chunk pictures note it to re-record. */
  previewsDrawn: boolean
  /** Nodes whose image fills drew each image while previews were on, for redrawing them sharper. */
  readonly fillUsers: Map<string, Set<string>>
  /** Encoded previews waiting for bounded CanvasKit materialization. */
  readonly encodedPreviewHashes: Set<string>
  readonly encodedPreviewKeys: Set<string>
  /** Images whose sharper preview became drawable since the last frame. */
  readonly decodedPreviewHashes: Set<string>
  readonly decodedPreviewKeys: Set<string>
  /** Camera/content/DPR snapshot whose image demands the last frame scheduled. */
  previewDemandSignature: string | number | null
  /** When a stable view first became small enough to prefer a lower preview level. */
  readonly previewDowngradeSince: Map<string, number>
  /** Preview levels selected by the frame while pressure is evaluated. */
  readonly usedPreviewKeys: Set<string>
  /** Levels CanvasKit refused because they exceeded its budget, retried only after a document reset. */
  readonly rejectedPreviewKeys: Set<string>
  supersampledOutput: SupersampledOutput | null
  /**
   * Where the layer whose own content is drawing lands on the page while a presentation or a
   * playing timeline moves, turns or scales it, which its stored placement does not hold.
   */
  drawnLayer: { readonly nodeId: string; readonly world: Mat3 } | null
  exporting: ExportImages | null
  laidOutByShader: boolean
  samplingDetail: SamplingDetailRange
}

export function createRendererImages(): RendererImages {
  const images: RendererImages = {
    cache: createImageCache(),
    live: new Map(),
    memoryGraph: null,
    memoryPage: null,
    onPreviewReady: null,
    previews: new ImagePreviewCache((hash, key) => {
      images.encodedPreviewHashes.add(hash)
      images.encodedPreviewKeys.add(key)
      images.onPreviewReady?.(hash)
    }),
    detailScale: 1,
    previewsDrawn: false,
    fillUsers: new Map(),
    encodedPreviewHashes: new Set(),
    encodedPreviewKeys: new Set(),
    decodedPreviewHashes: new Set(),
    decodedPreviewKeys: new Set(),
    previewDemandSignature: null,
    previewDowngradeSince: new Map(),
    usedPreviewKeys: new Set(),
    rejectedPreviewKeys: new Set(),
    supersampledOutput: null,
    drawnLayer: null,
    exporting: null,
    laidOutByShader: false,
    samplingDetail: EVERY_DETAIL
  }
  return images
}

/** Forgets preview completions and demands when a canvas starts another document or preview mode. */
export function clearPreviewMemory(images: RendererImages): void {
  images.encodedPreviewHashes.clear()
  images.encodedPreviewKeys.clear()
  images.decodedPreviewHashes.clear()
  images.decodedPreviewKeys.clear()
  images.rejectedPreviewKeys.clear()
  images.previewDemandSignature = null
  images.previewDowngradeSince.clear()
  images.usedPreviewKeys.clear()
}
