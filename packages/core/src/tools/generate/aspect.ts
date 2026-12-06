import { minBy } from 'es-toolkit'

import type { AspectRatio } from './providers'

/** An aspect ratio as its width divided by its height. */
export function ratioOf(aspectRatio: AspectRatio): number {
  const [width, height] = aspectRatio.split(':').map(Number)
  return width / height
}

function logRatio(aspectRatio: AspectRatio): number {
  return Math.log(ratioOf(aspectRatio))
}

/**
 * The aspect ratio in `offered` closest to `width` by `height`, compared on a log scale so a
 * shape twice as wide is as far as one twice as tall. A size without area takes the first.
 */
export function closestAspectRatio<Ratio extends AspectRatio>(
  width: number,
  height: number,
  offered: readonly Ratio[]
): Ratio | undefined {
  if (!(width > 0 && height > 0)) return offered[0]
  const wanted = Math.log(width / height)
  return minBy(offered, (candidate) => Math.abs(logRatio(candidate) - wanted))
}

/** The proportions the ChatGPT backend draws a new picture in. */
export const IMAGE_ASPECT_RATIOS = ['1:1', '3:2', '2:3', '4:3', '3:4', '16:9', '9:16'] as const
export type ImageAspectRatio = (typeof IMAGE_ASPECT_RATIOS)[number]

/** The line that ends a prompt; the backend reads a picture's proportions from it. */
export function aspectRatioLine(ratio: ImageAspectRatio): string {
  const value = ratioOf(ratio)
  let shape = 'portrait (vertical)'
  if (value === 1) shape = 'square'
  else if (value > 1) shape = 'landscape (horizontal)'
  return `Aspect ratio: ${ratio}, ${shape} canvas.`
}
