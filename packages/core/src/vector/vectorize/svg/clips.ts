import svgpath from 'svgpath'

import type { VectorNetwork } from '@open-pencil/scene-graph'
import { parseSVGPath } from '@open-pencil/scene-graph/parse-path'
import type { Rect } from '@open-pencil/scene-graph/primitives'

import type { IconPathInfo, SVGClipPathInfo, SVGClipPathRegion } from '#core/icons/types'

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
 * Clip regions as networks in the target space. An objectBoundingBox clip follows the bounds of
 * what it clips, which text has only once laid out, so without bounds such a clip has no shapes.
 */
export function vectorizeClips(
  clipPaths: NonNullable<IconPathInfo['clipPaths']>,
  viewport: SVGViewportMapping,
  objectBounds: Rect | null,
  cache: ClipCache
): VectorizedClip[] {
  const hasObjectBoundingBoxClip = clipPaths.some(({ units }) => units === 'objectBoundingBox')
  const cached = hasObjectBoundingBoxClip ? undefined : cache.get(clipPaths)
  if (cached) return cached
  const clips = clipPaths.map((clipRegion) => ({
    id: clipRegion.id,
    visible: clipRegion.visible,
    shapes:
      clipRegion.units === 'objectBoundingBox' && !objectBounds
        ? []
        : clipRegion.paths.map((clipPath) => ({
            network: clipNetwork(clipPath, clipRegion.units, viewport, objectBounds),
            visible: clipPath.visible
          }))
  }))
  if (!hasObjectBoundingBoxClip) cache.set(clipPaths, clips)
  return clips
}

function clipNetwork(
  clipPath: SVGClipPathInfo,
  units: SVGClipPathRegion['units'],
  viewport: SVGViewportMapping,
  objectBounds: Rect | null
): VectorNetwork {
  let clipData = applySVGTransformToPath(clipPath.d, clipPath.transform ?? null)
  if (units === 'objectBoundingBox' && objectBounds) {
    clipData = svgpath(clipData)
      .scale(objectBounds.width, objectBounds.height)
      .translate(objectBounds.x, objectBounds.y)
      .toString()
    return parseSVGPath(clipData, clipPath.fillRule, { includeOpenRegions: true })
  }
  return parseSVGPath(mapSVGPathToViewport(clipData, viewport), clipPath.fillRule, {
    includeOpenRegions: true
  })
}
