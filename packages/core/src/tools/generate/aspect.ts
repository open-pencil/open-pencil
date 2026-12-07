import { minBy } from 'es-toolkit'

import type { AspectRatio } from './providers'

function logRatio(aspectRatio: AspectRatio): number {
  const [width, height] = aspectRatio.split(':').map(Number)
  return Math.log(width / height)
}

/**
 * The aspect ratio in `offered` closest to `width` by `height`, compared on a log scale so a
 * shape twice as wide is as far as one twice as tall. A size without area takes the first.
 */
export function closestAspectRatio(
  width: number,
  height: number,
  offered: readonly AspectRatio[]
): AspectRatio | undefined {
  if (!(width > 0 && height > 0)) return offered[0]
  const wanted = Math.log(width / height)
  return minBy(offered, (candidate) => Math.abs(logRatio(candidate) - wanted))
}
