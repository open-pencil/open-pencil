import Matrix, { type Mat3 } from '#scene-graph/matrix'
import type { Transform3dFunction } from '#scene-graph/transform3d/types'
import valueParser from 'postcss-value-parser'

import { appendAll } from '@open-pencil/std/arrays'

import { splitCSSValue } from '../values'
import { angle, depth, factor, length, numbers, type CSSTransformBox } from './values'

/** The properties that transform an element, as CSS applies them: translate, rotate, scale, transform. */
export interface CSSTransformStyle {
  transform?: string
  translate?: string
  rotate?: string
  scale?: string
}

/** One thing a transform does: something to the plane alone, or a function of space. */
export type TransformStep = { type: 'PLANE'; matrix: Mat3 } | Transform3dFunction

/** The steps a value makes, or null when it cannot be read. */
type Steps = TransformStep[] | null

const inPlane = (matrix: Mat3): TransformStep => ({ type: 'PLANE', matrix })

const radians = (degrees: number) => (degrees * Math.PI) / 180

function translation(
  x: string,
  y: string | undefined,
  z: string | undefined,
  box: CSSTransformBox
): Steps {
  const dx = length(x, box.width)
  const dy = y === undefined ? 0 : length(y, box.height)
  const dz = z === undefined ? 0 : depth(z)
  if (dx === null || dy === null || dz === null) return null
  const across = dx === 0 && dy === 0 ? [] : [inPlane(Matrix.translated(dx, dy))]
  return dz === 0 ? across : [...across, { type: 'TRANSLATE_Z', offset: dz }]
}

/** A scaling of depth alone, which moves nothing on the plane until a later function turns it. */
const deepened = (by: number): TransformStep => ({
  type: 'MATRIX_3D',
  matrix: [1, 0, 0, 0, 0, 1, 0, 0, 0, 0, by, 0, 0, 0, 0, 1]
})

/** Whether a step changes depth in proportion and nothing else. */
export function deepens(step: TransformStep): boolean {
  if (step.type !== 'MATRIX_3D') return false
  const flat = deepened(step.matrix[10])
  return flat.type === 'MATRIX_3D' && flat.matrix.every((value, at) => value === step.matrix[at])
}

function scaling(x: string, y: string | undefined, z?: string): Steps {
  const sx = factor(x)
  const sy = y === undefined ? sx : factor(y)
  const sz = z === undefined ? 1 : factor(z)
  if (sx === null || sy === null || sz === null) return null
  const scaled = [inPlane(Matrix.scaled(sx, sy))]
  return sz === 1 ? scaled : [...scaled, deepened(sz)]
}

function skewing(x: string | undefined, y: string | undefined): Steps {
  const ax = x === undefined ? 0 : angle(x)
  const ay = y === undefined ? 0 : angle(y)
  if (ax === null || ay === null) return null
  return [inPlane([1, Math.tan(radians(ax)), 0, Math.tan(radians(ay)), 1, 0, 0, 0, 1])]
}

const AXES = ['ROTATE_X', 'ROTATE_Y', 'ROTATE_Z'] as const

function turning(type: (typeof AXES)[number], value: string | undefined): Steps {
  const degrees = value === undefined ? null : angle(value)
  return degrees === null ? null : [{ type, angle: degrees }]
}

/** A turn about any axis: as one about x, y, or z where it is, and as a matrix elsewhere. */
function turningAbout(axis: string[], value: string): Steps {
  const along = numbers(axis)
  const degrees = angle(value)
  if (along === null || degrees === null) return null
  const reach = Math.hypot(...along)
  // CSS turns nothing about an axis that points nowhere.
  if (reach === 0) return []
  const main = along.findIndex((part) => Math.abs(part) === reach)
  if (main !== -1) return [{ type: AXES[main], angle: along[main] < 0 ? 0 - degrees : degrees }]
  const [x, y, z] = along.map((part) => part / reach)
  const s = Math.sin(radians(degrees))
  const c = Math.cos(radians(degrees))
  const t = 1 - c
  // prettier-ignore
  const matrix = [
    t * x * x + c, t * x * y - s * z, t * x * z + s * y, 0,
    t * x * y + s * z, t * y * y + c, t * y * z - s * x, 0,
    t * x * z - s * y, t * y * z + s * x, t * z * z + c, 0,
    0, 0, 0, 1
  ]
  return [{ type: 'MATRIX_3D', matrix }]
}

function affine([a, b, c, d, e, f]: number[]): TransformStep {
  return inPlane([a, c, e, b, d, f, 0, 0, 1])
}

/** A `matrix3d`, which lists its columns: as steps of the plane and of depth where it is only that. */
function spaceMatrix(m: number[]): TransformStep[] {
  const outOfPlane = [m[2], m[3], m[6], m[7], m[8], m[9], m[11], m[15] - 1]
  if (outOfPlane.some((value) => value !== 0)) {
    return [{ type: 'MATRIX_3D', matrix: m.map((_, at) => m[(at % 4) * 4 + Math.floor(at / 4)]) }]
  }
  return [
    affine([m[0], m[1], m[4], m[5], m[12], m[13]]),
    ...(m[14] === 0 ? [] : [{ type: 'TRANSLATE_Z', offset: m[14] } as const]),
    ...(m[10] === 1 ? [] : [deepened(m[10])])
  ]
}

function viewedFrom(value: string): Steps {
  if (value.toLowerCase() === 'none') return []
  const distance = depth(value)
  return distance === null || distance < 0 ? null : [{ type: 'PERSPECTIVE', distance }]
}

/** A transform function: how many arguments it takes, and the steps they make. */
interface TransformFunction {
  arity: readonly [min: number, max: number]
  build: (args: string[], box: CSSTransformBox) => Steps
}

/** The transform functions by lowercase name. */
const TRANSFORM_FUNCTIONS: Partial<Record<string, TransformFunction>> = {
  matrix: {
    arity: [6, 6],
    build: (args) => {
      const m = numbers(args)
      return m && [affine(m)]
    }
  },
  matrix3d: {
    arity: [16, 16],
    build: (args) => {
      const m = numbers(args)
      return m && spaceMatrix(m)
    }
  },
  perspective: { arity: [1, 1], build: (args) => viewedFrom(args[0]) },
  translate: {
    arity: [1, 2],
    build: (args, box) => translation(args[0], args.at(1), undefined, box)
  },
  translate3d: { arity: [3, 3], build: ([x, y, z], box) => translation(x, y, z, box) },
  translatex: {
    arity: [1, 1],
    build: (args, box) => translation(args[0], undefined, undefined, box)
  },
  translatey: { arity: [1, 1], build: (args, box) => translation('0', args[0], undefined, box) },
  translatez: { arity: [1, 1], build: (args, box) => translation('0', '0', args[0], box) },
  rotate: { arity: [1, 1], build: (args) => turning('ROTATE_Z', args[0]) },
  rotatex: { arity: [1, 1], build: (args) => turning('ROTATE_X', args[0]) },
  rotatey: { arity: [1, 1], build: (args) => turning('ROTATE_Y', args[0]) },
  rotatez: { arity: [1, 1], build: (args) => turning('ROTATE_Z', args[0]) },
  rotate3d: { arity: [4, 4], build: (args) => turningAbout(args.slice(0, 3), args[3]) },
  scale: { arity: [1, 2], build: (args) => scaling(args[0], args.at(1)) },
  scale3d: { arity: [3, 3], build: ([x, y, z]) => scaling(x, y, z) },
  scalex: { arity: [1, 1], build: (args) => scaling(args[0], '1') },
  scaley: { arity: [1, 1], build: (args) => scaling('1', args[0]) },
  scalez: { arity: [1, 1], build: (args) => scaling('1', '1', args[0]) },
  skew: { arity: [1, 2], build: (args) => skewing(args[0], args.at(1)) },
  skewx: { arity: [1, 1], build: (args) => skewing(args[0], undefined) },
  skewy: { arity: [1, 1], build: (args) => skewing(undefined, args[0]) }
}

/**
 * A function's arguments, which CSS separates with commas: null when one is missing, or two
 * stand without a comma between them.
 */
function functionArguments(nodes: valueParser.Node[]): string[] | null {
  const parts = nodes.filter((node) => node.type !== 'space' && node.type !== 'comment')
  const args: string[] = []
  for (const [index, node] of parts.entries()) {
    const expectsArgument = index % 2 === 0
    if (expectsArgument && node.type !== 'word') return null
    if (!expectsArgument && (node.type !== 'div' || node.value !== ',')) return null
    if (expectsArgument) args.push(node.value)
  }
  return parts.length % 2 === 1 ? args : null
}

/** One transform function's steps; null for one this does not know or cannot read. */
function transformFunction(name: string, args: string[], box: CSSTransformBox): Steps {
  // Own names only, so `constructor` or `__proto__` reads as unknown instead of a prototype member.
  const fn = Object.hasOwn(TRANSFORM_FUNCTIONS, name) ? TRANSFORM_FUNCTIONS[name] : undefined
  if (!fn || args.length < fn.arity[0] || args.length > fn.arity[1]) return null
  return fn.build(args, box)
}

/** What a CSS `transform` does, in its order: nothing for `none`, null when it cannot be read. */
export function transformSteps(value: string | undefined, box: CSSTransformBox): Steps {
  const text = value?.trim()
  if (!text || text === 'none') return []
  const steps: TransformStep[] = []
  for (const node of valueParser(text).nodes) {
    if (node.type === 'space' || node.type === 'comment') continue
    if (node.type !== 'function') return null
    const args = functionArguments(node.nodes)
    const made = args && transformFunction(node.value.toLowerCase(), args, box)
    if (!made) return null
    appendAll(steps, made)
  }
  return steps
}

/** The `rotate` property: an angle, about the z axis unless it names another. */
function rotateSteps(parts: string[]): Steps {
  const at = parts.findIndex((part) => angle(part) !== null && !Number.isFinite(Number(part)))
  const turn = at === -1 ? parts.at(-1) : parts[at]
  if (turn === undefined) return null
  const axis = at === -1 ? parts.slice(0, -1) : parts.filter((_, index) => index !== at)
  if (axis.length === 0) return turning('ROTATE_Z', turn)
  if (axis.length === 3) return turningAbout(axis, turn)
  const named = ['x', 'y', 'z'].indexOf(axis[0].toLowerCase())
  return axis.length === 1 && named !== -1 ? turning(AXES[named], turn) : null
}

/** A transform property's steps; none when it is unset or `none`. */
function property(value: string | undefined, parse: (parts: string[]) => Steps): Steps {
  const text = value?.trim()
  return !text || text === 'none' ? [] : parse(splitCSSValue(text))
}

/** A property of one to three values, across, down, and in depth. */
function threeValues(
  value: string | undefined,
  parse: (x: string, y: string | undefined, z: string | undefined) => Steps
): Steps {
  return property(value, (parts) => {
    const x = parts.at(0)
    return x === undefined || parts.length > 3 ? null : parse(x, parts.at(1), parts.at(2))
  })
}

/**
 * What an element's `translate`, `rotate`, `scale`, and `transform` do together, in the order CSS
 * applies them. Null when one of them cannot be read.
 */
export function styleSteps(style: CSSTransformStyle, box: CSSTransformBox): Steps {
  const made = [
    threeValues(style.translate, (x, y, z) => translation(x, y, z, box)),
    property(style.rotate, rotateSteps),
    threeValues(style.scale, scaling),
    transformSteps(style.transform, box)
  ]
  return made.some((steps) => steps === null) ? null : made.flatMap((steps) => steps ?? [])
}

/** What a step does to the plane, or null for one that leaves it. */
export function planeOf(step: TransformStep): Mat3 | null {
  if (step.type === 'PLANE') return step.matrix
  return step.type === 'ROTATE_Z' ? Matrix.rotated(radians(step.angle)) : null
}
