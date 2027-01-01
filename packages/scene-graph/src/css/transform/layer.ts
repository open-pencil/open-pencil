import { MAX_SKEW } from '#scene-graph/layout/limits'
import Matrix, { type Mat3 } from '#scene-graph/matrix'
import type { Vector } from '#scene-graph/primitives'
import { planeInSpace } from '#scene-graph/transform3d/space'
import type { FixedOrderTransform3d, Transform3dFunction } from '#scene-graph/transform3d/types'

import { appendAll } from '@open-pencil/std/arrays'

import {
  deepens,
  planeOf,
  styleSteps,
  transformSteps,
  type CSSTransformStyle,
  type TransformStep
} from './steps'
import type { CSSTransformBox } from './values'

type FixedOrder = Pick<
  FixedOrderTransform3d,
  'type' | 'translateZ' | 'rotateX' | 'rotateY' | 'rotateZ'
>

/** An element's transforms as a layer holds them. */
export interface CSSLayerTransform {
  /** What places the layer on its parent's plane, about the transform origin. */
  plane: Mat3
  /** How the layer then turns out of that plane, or null when it does not. */
  space: FixedOrder | { type: 'FREEFORM'; functions: Transform3dFunction[] } | null
  /**
   * How far the last functions move the layer before it turns. `plane` counts it, so the layer
   * turns about the origin less this.
   */
  offset: Vector
}

/** Differences smaller than this are rounding. */
const EPSILON = 1e-6

/** Whether a layer can take a matrix by its place, turn, skew, and flips, keeping its size. */
function placesLayer([a, c, , b, d]: Mat3): boolean {
  const keepsSize = [Math.hypot(a, b), Math.hypot(c, d)].every((to) => Math.abs(to - 1) < EPSILON)
  return keepsSize && Math.abs(a * c + b * d) <= Math.sin(((MAX_SKEW + EPSILON) * Math.PI) / 180)
}

const isMove = ([a, b, , c, d]: Mat3) => a === 1 && b === 0 && c === 0 && d === 1

const asFunction = (step: TransformStep): Transform3dFunction =>
  step.type === 'PLANE' ? { type: 'MATRIX_3D', matrix: [...planeInSpace(step.matrix)] } : step

const inDepth = (offset: number): Transform3dFunction[] =>
  offset === 0 ? [] : [{ type: 'TRANSLATE_Z', offset }]

const FIXED_ORDER = ['TRANSLATE_Z', 'ROTATE_X', 'ROTATE_Y', 'ROTATE_Z']

/** Functions in the fixed order where they are in it, and as they are elsewhere. */
function inOrder(functions: Transform3dFunction[]): NonNullable<CSSLayerTransform['space']> {
  const sums: FixedOrder = {
    type: 'FIXED_ORDER',
    translateZ: 0,
    rotateX: 0,
    rotateY: 0,
    rotateZ: 0
  }
  let reached = 0
  for (const fn of functions) {
    const at = FIXED_ORDER.indexOf(fn.type)
    if (at < reached) return { type: 'FREEFORM', functions }
    reached = at
    if (fn.type === 'TRANSLATE_Z') sums.translateZ += fn.offset
    if (fn.type === 'ROTATE_X') sums.rotateX += fn.angle
    if (fn.type === 'ROTATE_Y') sums.rotateY += fn.angle
    if (fn.type === 'ROTATE_Z') sums.rotateZ += fn.angle
  }
  return sums
}

/**
 * What the steps before the first turn place on the plane, with the rest as functions. A move in
 * depth goes with any of them, since neither changes what the other does.
 */
function placedFirst(steps: TransformStep[], turns: boolean) {
  let plane = Matrix.identity()
  const rest: TransformStep[] = []
  let moved = 0
  for (const step of steps) {
    if (step.type === 'TRANSLATE_Z') moved += step.offset
    const matrix = planeOf(step)
    if (!matrix) continue
    const next = Matrix.multiply(plane, matrix)
    // A scale before a turn stretches what the turn made, which the layer's size cannot do.
    if (rest.length === 0 && (!turns || placesLayer(next))) plane = next
    else rest.push(step)
  }
  return { plane, functions: [...inDepth(moved), ...rest.map(asFunction)] }
}

/**
 * The transform a layer takes from an element's `translate`, `rotate`, `scale`, and `transform`,
 * which CSS applies in that order, about an origin `originDepth` in front of the element. What
 * comes before the first turn out of the plane is the layer's place and turn on it; the rest is
 * its 3D transform, in the fixed order where it is written in it. Null when a value cannot be read.
 */
export function parseCSSLayerTransform(
  style: CSSTransformStyle,
  box: CSSTransformBox,
  originDepth = 0
): CSSLayerTransform | null {
  const read = styleSteps(style, box)
  if (!read) return null
  const steps = [...inDepth(originDepth), ...read, ...inDepth(0 - originDepth)]
  while (steps.length > 0 && deepens(steps[steps.length - 1])) steps.pop()
  const turnsAt = steps.findIndex((step) => !planeOf(step) && step.type !== 'TRANSLATE_Z')
  const head = turnsAt === -1 ? steps : steps.slice(0, turnsAt)
  const tail = turnsAt === -1 ? [] : steps.slice(turnsAt)
  const offset = { x: 0, y: 0 }
  for (let last = tail.at(-1); last?.type === 'PLANE' && isMove(last.matrix); last = tail.at(-1)) {
    offset.x += last.matrix[2]
    offset.y += last.matrix[5]
    tail.pop()
  }
  const { plane, functions } = placedFirst(head, tail.length > 0)
  appendAll(functions, tail.map(asFunction))
  return {
    plane: Matrix.multiply(plane, Matrix.translated(offset.x, offset.y)),
    space: functions.length > 0 ? inOrder(functions) : null,
    offset
  }
}

/** No box, for a transform read apart from a layer, whose percentages then have nothing to be of. */
const NO_BOX = { width: Number.NaN, height: Number.NaN }

/**
 * The functions of a CSS `transform` as a layer's 3D transform alone, leaving its place to the
 * layer: in the fixed order where they are written in it. Null for none, and for a value that
 * cannot be read, percentages included.
 */
export function parseCSSTransform3d(value: string): CSSLayerTransform['space'] {
  const functions = transformSteps(value, NO_BOX)?.map(asFunction) ?? []
  const read = functions.every(
    (fn) => fn.type !== 'MATRIX_3D' || fn.matrix.every((part) => Number.isFinite(part))
  )
  return read && functions.length > 0 ? inOrder(functions) : null
}
