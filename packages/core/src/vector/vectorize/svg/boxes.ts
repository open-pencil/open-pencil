import type { VectorNetwork } from '@open-pencil/scene-graph'
import { computeAccurateBounds, computeBounds } from '@open-pencil/scene-graph/geometry'
import Matrix, { type Mat3 } from '@open-pencil/scene-graph/matrix'
import { transformVectorNetwork } from '@open-pencil/scene-graph/vector-network'

import { type SVGViewportMapping, svgPlacementMatrix } from './transform'

/**
 * The matrix from the unit square to the box of `networks`, measured as `objectBoundingBox` is:
 * along the axes of `space`, the user space they were drawn in, so a rotated or flipped element's
 * box turns with it. Null when the box has no area.
 */
export function objectBoxMatrix(
  networks: readonly VectorNetwork[],
  space: string | null,
  viewport: SVGViewportMapping
): Mat3 | null {
  const placement = svgPlacementMatrix(space, viewport)
  const inverse = Matrix.invert(placement)
  // A path without a point has no place, so it adds nothing to the box.
  const drawn = networks.filter((network) => network.vertices.length > 0)
  if (!inverse || drawn.length === 0) return null
  const { x, y, width, height } = computeBounds(
    drawn.map((network) => computeAccurateBounds(transformVectorNetwork(inverse, network)))
  )
  if (width <= 0 || height <= 0) return null
  return Matrix.multiply(placement, [width, 0, x, 0, height, y, 0, 0, 1])
}
