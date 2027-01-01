import { round } from 'es-toolkit/math'

import { IDENTITY } from './space'
import type { Transform3d, Transform3dFunction, TransformOrigin } from './types'

const DECIMALS = 6

const number = (value: number) => String(round(value, DECIMALS) + 0)

const CSS_TURNS = { ROTATE_X: 'rotateX', ROTATE_Y: 'rotateY', ROTATE_Z: 'rotateZ' } as const

function functionCSS(fn: Transform3dFunction): string {
  switch (fn.type) {
    case 'MATRIX_3D': {
      const [a, c, , x, b, d, , y] = fn.matrix
      const flat = fn.matrix.every(
        (value, at) => [0, 1, 3, 4, 5, 7].includes(at) || value === IDENTITY[at]
      )
      if (flat) return `matrix(${[a, b, c, d, x, y].map(number).join(', ')})`
      // CSS lists a matrix by its columns.
      const byColumn = fn.matrix.map((_, at) => fn.matrix[(at % 4) * 4 + Math.floor(at / 4)])
      return `matrix3d(${byColumn.map(number).join(', ')})`
    }
    case 'PERSPECTIVE':
      return `perspective(${number(fn.distance)}px)`
    case 'TRANSLATE_Z':
      return `translateZ(${number(fn.offset)}px)`
    default:
      return `${CSS_TURNS[fn.type]}(${number(fn.angle)}deg)`
  }
}

/**
 * A 3D transform as the functions CSS `transform` lists, leaving out the turns and moves of none
 * unless `whole`, which an animation needs: CSS eases each function into the one in its place.
 */
export function cssTransform3d(transform: Transform3d, whole = false): string {
  if (transform.type === 'FREEFORM') return transform.functions.map(functionCSS).join(' ')
  const { translateZ, rotateX, rotateY, rotateZ } = transform
  const functions: Transform3dFunction[] = []
  if (whole || translateZ !== 0) functions.push({ type: 'TRANSLATE_Z', offset: translateZ })
  if (whole || rotateX !== 0) functions.push({ type: 'ROTATE_X', angle: rotateX })
  if (whole || rotateY !== 0) functions.push({ type: 'ROTATE_Y', angle: rotateY })
  if (whole || rotateZ !== 0) functions.push({ type: 'ROTATE_Z', angle: rotateZ })
  return functions.map(functionCSS).join(' ')
}

/** An origin as CSS `transform-origin` and `perspective-origin` write it. */
export function cssOrigin({ x, y }: TransformOrigin): string {
  return [x, y]
    .map(({ unit, value }) => `${number(value)}${unit === 'PERCENT' ? '%' : 'px'}`)
    .join(' ')
}
