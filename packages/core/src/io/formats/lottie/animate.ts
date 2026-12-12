import { isEqual, uniqWith } from 'es-toolkit'

import type { Easing } from '@open-pencil/scene-graph'
import { segmentProgress } from '@open-pencil/scene-graph/motion'
import { easingBezier, easingSpring } from '@open-pencil/scene-graph/variables'
import { maxOf, minOf } from '@open-pencil/std/arrays'

import type { LottieBezier, LottieKeyframe, LottieTangent, LottieValue } from './model'

/** How finely a stretch no keyframe easing draws is sampled, steps a second. */
const SAMPLES_PER_SECOND = 30

/** Where inside a stretch an easing is checked against the motion, as shares of it. */
const CHECKS = [0.2, 0.5, 0.8]

/** How far a sample may stray from the line its kept neighbours draw, as a share of its range. */
const SAMPLE_TOLERANCE = 0.005

/** How a stretch eases in Lottie: a curve, held until it ends, or straight. */
type StretchEase =
  | { kind: 'curve'; x1: number[]; y1: number[]; x2: number[]; y2: number[] }
  | { kind: 'hold' }

const LINEAR: StretchEase = { kind: 'curve', x1: [0], y1: [0], x2: [1], y2: [1] }

/** What a layer is at a moment: its Lottie description, with every property still unanimated. */
export type Describe<T> = (time: number) => T

/** The easings a stretch's keyframes give it, which the motion it draws may follow. */
export type StretchEasings = (from: number, to: number) => Easing[]

export interface AnimateOptions<T> {
  /** The moments motion changes course at, in seconds, ascending, the first and last included. */
  times: number[]
  describe: Describe<T>
  easings: StretchEasings
  /** Frames a second. */
  frameRate: number
}

type Path = (string | number)[]

function isProperty(value: unknown): value is { a: 0; k: LottieValue } {
  return (
    typeof value === 'object' && value !== null && 'a' in value && value.a === 0 && 'k' in value
  )
}

/** The paths of every property in `value`, depth first. */
function propertyPaths(value: unknown, path: Path = [], found: Path[] = []): Path[] {
  if (isProperty(value)) {
    found.push(path)
    return found
  }
  if (Array.isArray(value))
    value.forEach((item, index) => propertyPaths(item, [...path, index], found))
  else if (typeof value === 'object' && value !== null)
    for (const [key, item] of Object.entries(value)) propertyPaths(item, [...path, key], found)
  return found
}

function at(value: unknown, path: Path): unknown {
  let current = value
  for (const key of path) {
    if (typeof current !== 'object' || current === null) return undefined
    current = (current as Record<string | number, unknown>)[key]
  }
  return current
}

function isBezier(value: unknown): value is LottieBezier {
  return typeof value === 'object' && value !== null && 'v' in value
}

/** A property's value as numbers, and the shape they come in, which values eased together share. */
function numbers(value: unknown): { shape: string; values: number[] } | null {
  if (typeof value === 'number') return { shape: 'n', values: [value] }
  if (Array.isArray(value) && value.every((item) => typeof item === 'number'))
    return { shape: `a${value.length}`, values: value }
  if (isBezier(value))
    return {
      shape: `b${value.c ? 'c' : 'o'}${value.v.length}`,
      values: [...value.v.flat(), ...value.i.flat(), ...value.o.flat()]
    }
  return null
}

const close = (a: number, b: number, tolerance: number) => Math.abs(a - b) <= tolerance

/** How closely an eased value must meet the motion's, for a change of `span`. */
const toleranceFor = (span: number) => 1e-4 + 1e-3 * Math.abs(span)

function curveOf(easing: Easing): { x1: number; y1: number; x2: number; y2: number } | null {
  if (easing.easing === 'HOLD' || easingSpring(easing)) return null
  return easingBezier(easing) ?? { x1: 0, y1: 0, x2: 1, y2: 1 }
}

/** Whether `easing` eases `from` to `to` through `checks`, each a share of the stretch and the value then. */
function follows(
  easing: Easing,
  from: number,
  to: number,
  checks: { share: number; value: number }[]
): boolean {
  const tolerance = toleranceFor(to - from)
  return checks.every(({ share, value }) =>
    close(from + (to - from) * segmentProgress(easing, share, 1), value, tolerance)
  )
}

/**
 * The easing a stretch from `from` to `to` takes, by dimension, as one of `easings` draws it
 * through the values at `checks`: one easing for every dimension when one fits, else one each, or
 * null when the motion follows none of them.
 */
function fitStretch(
  easings: Easing[],
  from: number[],
  to: number[],
  checks: { share: number; values: number[] }[],
  perDimension: boolean
): StretchEase | null {
  const dimension = (index: number) =>
    checks.map(({ share, values }) => ({ share, value: values[index] }))
  const fits = (easing: Easing, index: number) =>
    follows(easing, from[index], to[index], dimension(index))
  const all = from.map((_, index) => index)
  for (const easing of easings) {
    if (!all.every((index) => fits(easing, index))) continue
    const curve = curveOf(easing)
    if (!curve) return easing.easing === 'HOLD' ? { kind: 'hold' } : null
    return { kind: 'curve', x1: [curve.x1], y1: [curve.y1], x2: [curve.x2], y2: [curve.y2] }
  }
  if (!perDimension || from.length < 2) return null
  const curves = all.map((index) => {
    const easing = easings.find((each) => curveOf(each) && fits(each, index))
    return easing ? curveOf(easing) : null
  })
  if (curves.some((curve) => !curve)) return null
  const picked = curves.flatMap((curve) => (curve ? [curve] : []))
  return {
    kind: 'curve',
    x1: picked.map((curve) => curve.x1),
    y1: picked.map((curve) => curve.y1),
    x2: picked.map((curve) => curve.x2),
    y2: picked.map((curve) => curve.y2)
  }
}

function tangent(x: number[], y: number[]): LottieTangent {
  return x.length === 1 ? { x: x[0], y: y[0] } : { x, y }
}

function keyframe(frame: number, value: LottieValue, ease: StretchEase | null): LottieKeyframe {
  const s = (typeof value === 'number' || isBezier(value) ? [value] : value) as LottieKeyframe['s']
  if (!ease) return { t: frame, s }
  if (ease.kind === 'hold') return { t: frame, s, h: 1 }
  return { t: frame, s, o: tangent(ease.x1, ease.y1), i: tangent(ease.x2, ease.y2) }
}

/** The samples of a run that the line between those kept either side does not already draw. */
function simplified<T>(run: { time: number; value: T; numbers: number[] }[]) {
  if (run.length < 3) return run
  const width = run[0].numbers.length
  const span = Array.from({ length: width }, (_, index) => {
    const values = run.map((sample) => sample.numbers[index])
    return maxOf(values) - minOf(values)
  })
  const keep = new Set([0, run.length - 1])
  const visit = (from: number, to: number) => {
    let farthest = -1
    let worst = 0
    for (let index = from + 1; index < to; index++) {
      const share = (run[index].time - run[from].time) / (run[to].time - run[from].time)
      for (let d = 0; d < width; d++) {
        const start = run[from].numbers[d]
        const line = start + (run[to].numbers[d] - start) * share
        const off = span[d] > 0 ? Math.abs(run[index].numbers[d] - line) / span[d] : 0
        if (off > worst) [worst, farthest] = [off, index]
      }
    }
    if (farthest < 0 || worst <= SAMPLE_TOLERANCE) return
    keep.add(farthest)
    visit(from, farthest)
    visit(farthest, to)
  }
  visit(0, run.length - 1)
  return run.filter((_, index) => keep.has(index))
}

function setAt(target: unknown, path: Path, value: unknown): void {
  const parent = at(target, path.slice(0, -1))
  if (typeof parent === 'object' && parent !== null)
    (parent as Record<string | number, unknown>)[path[path.length - 1]] = value
}

/**
 * A layer's Lottie description over its timeline: described at each moment its motion changes
 * course, with every property whose value changes keyframed. Each stretch between moments eases
 * as one of its keyframes' easings when that draws what the layer does at points inside it,
 * dimension by dimension where they differ; where none does, as a spring, a stretch where tracks
 * cross, or values that combine, it is sampled and straight between the samples it needs.
 */
export function animateDescription<T>({
  times,
  describe,
  easings,
  frameRate
}: AnimateOptions<T>): T {
  const cache = new Map<number, T>()
  const describeAt = (time: number): T => {
    const cached = cache.get(time)
    if (cached !== undefined) return cached
    const described = describe(time)
    cache.set(time, described)
    return described
  }
  const result = structuredClone(describeAt(times[0]))
  if (times.length < 2) return result
  const frame = (time: number) => time * frameRate
  for (const path of propertyPaths(result)) {
    const valueAt = (time: number) => at(describeAt(time), [...path, 'k']) as LottieValue
    const values = times.map(valueAt)
    if (values.every((value) => isEqual(value, values[0]))) continue
    const keyframes: LottieKeyframe[] = []
    for (let index = 0; index < times.length - 1; index++) {
      const [start, end] = [times[index], times[index + 1]]
      const [from, to] = [values[index], values[index + 1]]
      if (isEqual(from, to)) {
        keyframes.push(keyframe(frame(start), from, LINEAR))
        continue
      }
      const a = numbers(from)
      const b = numbers(to)
      // Contours with different vertices cannot ease into each other: the value changes at the end.
      if (!a || !b || a.shape !== b.shape) {
        keyframes.push(keyframe(frame(start), from, { kind: 'hold' }))
        continue
      }
      const checks = CHECKS.map((share) => ({
        share,
        values: numbers(valueAt(start + (end - start) * share))?.values ?? []
      }))
      const candidates = uniqWith(easings(start, end), isEqual)
      const ease =
        checks.every((check) => check.values.length === a.values.length) &&
        fitStretch(candidates, a.values, b.values, checks, !isBezier(from))
      if (ease) {
        keyframes.push(keyframe(frame(start), from, ease))
        continue
      }
      const steps = Math.max(2, Math.ceil((end - start) * SAMPLES_PER_SECOND))
      const run = Array.from({ length: steps + 1 }, (_, step) => {
        const time = start + ((end - start) * step) / steps
        // The ends are the stretch's own values; samples between are taken.
        let value = valueAt(time)
        if (step === 0) value = from
        if (step === steps) value = to
        return { time, value, numbers: numbers(value)?.values ?? [] }
      })
      const sameShape = run.every((sample) => sample.numbers.length === a.values.length)
      const kept = sameShape ? simplified(run) : run
      for (const sample of kept.slice(0, -1)) {
        const shape = numbers(sample.value)?.shape
        keyframes.push(
          keyframe(frame(sample.time), sample.value, shape === a.shape ? LINEAR : { kind: 'hold' })
        )
      }
    }
    keyframes.push(keyframe(frame(times[times.length - 1]), values[values.length - 1], null))
    setAt(result, path, { a: 1, k: keyframes })
  }
  return result
}
