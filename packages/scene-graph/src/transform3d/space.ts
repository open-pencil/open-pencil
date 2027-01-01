import Matrix, { type Mat3 } from '../matrix'
import type { Transform3d, Transform3dFunction } from './types'

/** A transform of 3D space: sixteen numbers, row by row, mapping column vectors. */
export type Mat4 = readonly number[]

/** CSS and Figma draw a perspective nearer than this as if the viewer stood here. */
const NEAREST_VIEWER = 1

export const IDENTITY: Mat4 = [1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1]

function multiply2(a: Mat4, b: Mat4): Mat4 {
  return Array.from({ length: 16 }, (_, index) => {
    const row = index - (index % 4)
    const column = index % 4
    return (
      a[row] * b[column] +
      a[row + 1] * b[column + 4] +
      a[row + 2] * b[column + 8] +
      a[row + 3] * b[column + 12]
    )
  })
}

export const multiplySpace = (...matrices: Mat4[]): Mat4 => matrices.reduce(multiply2, IDENTITY)

/** A transform of the plane as one of space, which leaves depth alone. */
export const planeInSpace = ([a, b, c, d, e, f, g, h, i]: Mat3): Mat4 => [
  a,
  b,
  0,
  c,
  d,
  e,
  0,
  f,
  0,
  0,
  1,
  0,
  g,
  h,
  0,
  i
]

/** What a transform of space does to the plane at no depth, once seen flat. */
export const flattened = (m: Mat4): Mat3 => [
  m[0],
  m[1],
  m[3],
  m[4],
  m[5],
  m[7],
  m[12],
  m[13],
  m[15]
]

export const perspectiveFrom = (distance: number): Mat4 => [
  1,
  0,
  0,
  0,
  0,
  1,
  0,
  0,
  0,
  0,
  1,
  0,
  0,
  0,
  -1 / Math.max(distance, NEAREST_VIEWER),
  1
]

const movedInDepth = (z: number): Mat4 => [1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, z, 0, 0, 0, 1]

/** Sine and cosine in degrees, exact at quarter turns so a layer seen edge-on is seen as such. */
function turn(degrees: number): { s: number; c: number } {
  const quarters = degrees / 90
  if (Number.isInteger(quarters)) {
    const quarter = ((quarters % 4) + 4) % 4
    return { s: [0, 1, 0, -1][quarter], c: [1, 0, -1, 0][quarter] }
  }
  const radians = (degrees * Math.PI) / 180
  return { s: Math.sin(radians), c: Math.cos(radians) }
}

function aboutX(degrees: number): Mat4 {
  const { s, c } = turn(degrees)
  return [1, 0, 0, 0, 0, c, -s, 0, 0, s, c, 0, 0, 0, 0, 1]
}

function aboutY(degrees: number): Mat4 {
  const { s, c } = turn(degrees)
  return [c, 0, s, 0, 0, 1, 0, 0, -s, 0, c, 0, 0, 0, 0, 1]
}

function aboutZ(degrees: number): Mat4 {
  const { s, c } = turn(degrees)
  return [c, -s, 0, 0, s, c, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1]
}

function functionInSpace(fn: Transform3dFunction): Mat4 {
  switch (fn.type) {
    case 'MATRIX_3D':
      return fn.matrix
    case 'PERSPECTIVE':
      return perspectiveFrom(fn.distance)
    case 'TRANSLATE_Z':
      return movedInDepth(fn.offset)
    case 'ROTATE_X':
      return aboutX(fn.angle)
    case 'ROTATE_Y':
      return aboutY(fn.angle)
    default:
      return aboutZ(fn.angle)
  }
}

/** A layer's 3D transform about the origin of its own axes. */
export function transformInSpace(transform: Transform3d): Mat4 {
  if (transform.type === 'FREEFORM') {
    return multiplySpace(...transform.functions.map(functionInSpace))
  }
  return multiplySpace(
    movedInDepth(transform.translateZ),
    aboutX(transform.rotateX),
    aboutY(transform.rotateY),
    aboutZ(transform.rotateZ)
  )
}

/** `matrix` about the point `x`, `y` of the plane rather than the origin. */
export const aboutPoint = (matrix: Mat4, x: number, y: number): Mat4 =>
  multiplySpace(
    planeInSpace(Matrix.translated(x, y)),
    matrix,
    planeInSpace(Matrix.translated(-x, -y))
  )

export function determinant3(m: Mat3): number {
  return (
    m[0] * (m[4] * m[8] - m[5] * m[7]) -
    m[1] * (m[3] * m[8] - m[5] * m[6]) +
    m[2] * (m[3] * m[7] - m[4] * m[6])
  )
}

export function determinant4(m: Mat4): number {
  const without = (column: number): Mat3 =>
    [4, 8, 12].flatMap((row) => [0, 1, 2, 3].filter((c) => c !== column).map((c) => m[row + c]))
  return (
    m[0] * determinant3(without(0)) -
    m[1] * determinant3(without(1)) +
    m[2] * determinant3(without(2)) -
    m[3] * determinant3(without(3))
  )
}
