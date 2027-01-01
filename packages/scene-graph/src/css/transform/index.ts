import Matrix, { type Mat3 } from '#scene-graph/matrix'
import { round as roundTo } from 'es-toolkit/math'

import { deepens, planeOf, styleSteps, transformSteps } from './steps'
import type { CSSTransformStyle, TransformStep } from './steps'
import type { CSSTransformBox } from './values'

export { parseCSSLayerTransform, parseCSSTransform3d, type CSSLayerTransform } from './layer'
export {
  parseCSSPosition,
  parseCSSOriginDepth,
  parseCSSTransformOrigin,
  transformOriginFromCSS
} from './origin'
export type { CSSTransformStyle } from './steps'
export type { CSSTransformBox } from './values'

const MATRIX_DECIMALS = 6

/**
 * A matrix as an SVG `transform` writes it, its offset to `offsetDecimals` places. The axes keep
 * six, since fewer would move the far edge of a large layer by whole pixels.
 */
export function svgMatrix(matrix: Mat3, offsetDecimals = MATRIX_DECIMALS): string {
  const [a, c, x, b, d, y] = matrix
  const axes = [a, b, c, d].map((value) => roundTo(value, MATRIX_DECIMALS))
  const offset = [x, y].map((value) => roundTo(value, offsetDecimals))
  return `matrix(${[...axes, ...offset].join(' ')})`
}

/**
 * What steps make of the plane together. Depth, which moves nothing on the plane without
 * perspective, is read and dropped; null for a turn out of it.
 */
function flat(steps: TransformStep[] | null): Mat3 | null {
  if (!steps) return null
  const onPlane = steps.filter((step) => step.type !== 'TRANSLATE_Z' && !deepens(step))
  const matrices = onPlane.map(planeOf)
  return matrices.includes(null)
    ? null
    : Matrix.multiply(Matrix.identity(), ...matrices.filter((matrix) => matrix !== null))
}

/**
 * A CSS `transform` as a 2D matrix about the transform origin, with percentages resolved against
 * `box`. The identity for `none`; null when it turns out of the plane or cannot be read.
 */
export function parseCSSTransform(value: string | undefined, box: CSSTransformBox): Mat3 | null {
  return flat(transformSteps(value, box))
}

/**
 * The 2D matrix about the transform origin that an element's `translate`, `rotate`, `scale`, and
 * `transform` make together, applied in that order as CSS applies them. Null when one of them
 * turns out of the plane or cannot be read.
 */
export function parseCSSTransforms(style: CSSTransformStyle, box: CSSTransformBox): Mat3 | null {
  return flat(styleSteps(style, box))
}
