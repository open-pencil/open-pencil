import type { VectorNetwork } from '@open-pencil/scene-graph'
import { parseSVGPath } from '@open-pencil/scene-graph/parse-path'
import { transformVectorNetwork } from '@open-pencil/scene-graph/vector-network'

import type { IconPathInfo, SVGClipPathRegion } from '#core/icons/types'

import { objectBoxMatrix } from './boxes'
import { type SVGViewportMapping, applySVGTransformToPath, mapSVGPathToViewport } from './transform'

export interface VectorizedClip {
  /** The `<clipPath>` element's `id`. */
  id: string
  /** False when the `<clipPath>` itself is hidden, so it clips nothing. */
  visible: boolean
  /** One network per clip shape, hidden ones included, as Figma keeps them. */
  shapes: Array<{ network: VectorNetwork; visible: boolean }>
}

export type ClipCache = WeakMap<NonNullable<IconPathInfo['clipPaths']>, VectorizedClip[]>

/**
 * Clip regions as networks in the target space. An objectBoundingBox clip follows the box of
 * `clipped`, what it clips. Text has a box only once laid out, so without one such a clip has no
 * shapes.
 */
export function vectorizeClips(
  clipPaths: NonNullable<IconPathInfo['clipPaths']>,
  viewport: SVGViewportMapping,
  clipped: readonly VectorNetwork[],
  cache: ClipCache
): VectorizedClip[] {
  const hasObjectBoundingBoxClip = clipPaths.some(({ units }) => units === 'objectBoundingBox')
  const cached = hasObjectBoundingBoxClip ? undefined : cache.get(clipPaths)
  if (cached) return cached
  const clips = clipPaths.map((region) => ({
    id: region.id,
    visible: region.visible,
    shapes: clipShapes(region, viewport, clipped)
  }))
  if (!hasObjectBoundingBoxClip) cache.set(clipPaths, clips)
  return clips
}

function clipShapes(
  { paths, units, space }: SVGClipPathRegion,
  viewport: SVGViewportMapping,
  clipped: readonly VectorNetwork[]
): VectorizedClip['shapes'] {
  const inBox = units === 'objectBoundingBox'
  const box = inBox ? objectBoxMatrix(clipped, space, viewport) : null
  if (inBox && !box) return []
  return paths.map(({ d, fillRule, transform, visible }) => {
    const drawn = applySVGTransformToPath(d, transform ?? null)
    const network = parseSVGPath(box ? drawn : mapSVGPathToViewport(drawn, viewport), fillRule, {
      includeOpenRegions: true
    })
    return { network: box ? transformVectorNetwork(box, network) : network, visible }
  })
}
