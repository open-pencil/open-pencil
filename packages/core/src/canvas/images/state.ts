import type { Canvas, Image, Surface } from '@open-pencil/canvaskit'
import type { SceneGraph } from '@open-pencil/scene-graph'
import type { VisualBounds } from '@open-pencil/scene-graph/geometry'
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
  /** Layers drawn as pictures, by id, where the target cannot draw them as they are. */
  readonly pictures?: ReadonlyMap<string, ExportPicture>
}

/** A layer drawn already, its opacity included, and where on the page it goes. */
export interface ExportPicture {
  readonly image: Image
  readonly bounds: VisualBounds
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
  /** Images whose sharper preview has decoded since the last frame. */
  readonly decodedPreviewHashes: Set<string>
  readonly decodedPreviewKeys: Set<string>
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
      images.decodedPreviewHashes.add(hash)
      images.decodedPreviewKeys.add(key)
      images.onPreviewReady?.(hash)
    }),
    detailScale: 1,
    previewsDrawn: false,
    fillUsers: new Map(),
    decodedPreviewHashes: new Set(),
    decodedPreviewKeys: new Set(),
    supersampledOutput: null,
    drawnLayer: null,
    exporting: null,
    laidOutByShader: false,
    samplingDetail: EVERY_DETAIL
  }
  return images
}
