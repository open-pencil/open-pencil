import { isEqual, uniq, uniqWith } from 'es-toolkit'
import * as v from 'valibot'

import type { Easing } from '@open-pencil/scene-graph'
import {
  MOTION_SAMPLES_PER_SECOND,
  segmentProgress,
  simplifiedSamples
} from '@open-pencil/scene-graph/motion'
import { easingBezier, easingSpring } from '@open-pencil/scene-graph/variables'
import { appendAll } from '@open-pencil/std/arrays'
import { isRecord } from '@open-pencil/std/records'

import type { LottieBezier, LottieKeyframe, LottieTangent, LottieValue } from './model'

/** Where inside a stretch an easing is checked against the motion, as shares of it. */
const CHECKS = [0.2, 0.5, 0.8]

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

const bezierSchema = v.object({
  c: v.boolean(),
  v: v.array(v.tuple([v.number(), v.number()])),
  i: v.array(v.tuple([v.number(), v.number()])),
  o: v.array(v.tuple([v.number(), v.number()]))
})

const valueSchema = v.union([v.number(), v.array(v.number()), bezierSchema])

/** A property that keeps one value, which the timeline may animate. */
const staticPropertySchema = v.object({ a: v.literal(0), k: valueSchema })

type StaticProperty = v.InferOutput<typeof staticPropertySchema>

/** Every unanimated property in `value`, depth first, with the path that reaches it. */
function properties(
  value: unknown,
  path: Path = [],
  found: { path: Path; property: StaticProperty }[] = []
) {
  if (v.is(staticPropertySchema, value)) {
    found.push({ path, property: value })
    return found
  }
  if (Array.isArray(value))
    value.forEach((item, index) => properties(item, [...path, index], found))
  else if (isRecord(value))
    for (const [key, item] of Object.entries(value)) properties(item, [...path, key], found)
  return found
}

function at(value: unknown, path: Path): unknown {
  let current = value
  for (const key of path) {
    if (Array.isArray(current) && typeof key === 'number') current = current[key]
    else if (isRecord(current) && typeof key === 'string') current = current[key]
    else return undefined
  }
  return current
}

const isBezier = (value: LottieValue): value is LottieBezier =>
  typeof value === 'object' && !Array.isArray(value)

/** A property's value as numbers, and the shape they come in, which values eased together share. */
function numbers(value: LottieValue): { shape: string; values: number[] } {
  if (typeof value === 'number') return { shape: 'n', values: [value] }
  if (!isBezier(value)) return { shape: `a${value.length}`, values: value }
  return {
    shape: `b${value.c ? 'c' : 'o'}${value.v.length}`,
    values: [...value.v.flat(), ...value.i.flat(), ...value.o.flat()]
  }
}

const close = (a: number, b: number, tolerance: number) => Math.abs(a - b) <= tolerance

/** How far apart two numbers may be and still be the same value, such as one turn computed twice. */
const SAME_VALUE = 1e-9

/**
 * Whether two values are the same but for rounding: of one shape, each number within
 * `SAME_VALUE`, so arithmetic that differs in its last bit across platforms writes no keyframes.
 */
function same(a: LottieValue, b: LottieValue): boolean {
  const x = numbers(a)
  const y = numbers(b)
  return (
    x.shape === y.shape &&
    x.values.every((value, index) => close(value, y.values[index], SAME_VALUE))
  )
}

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

/** A layer's description over its timeline, and whether its structure changed along the way. */
export interface AnimatedDescription<T> {
  description: T
  /**
   * Whether a moment described the layer with other properties than its first, as shapes that
   * gain or lose a contour: Lottie animates none of that, so each such value holds instead.
   */
  reshaped: boolean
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
}: AnimateOptions<T>): AnimatedDescription<T> {
  const cache = new Map<number, T>()
  const describeAt = (time: number): T => {
    const cached = cache.get(time)
    if (cached !== undefined) return cached
    const described = describe(time)
    cache.set(time, described)
    return described
  }
  const result = structuredClone(describeAt(times[0]))
  if (times.length < 2) return { description: result, reshaped: false }
  const found = properties(result)
  const layout = JSON.stringify(found.map(({ path }) => path))
  const structure = {
    reshaped: times.some(
      (time) => JSON.stringify(properties(describeAt(time)).map(({ path }) => path)) !== layout
    )
  }
  const frame = (time: number) => time * frameRate
  for (const { path, property } of found) {
    // A value a moment lacks, its structure changed, holds the one before it.
    const valueAt = (time: number, before: LottieValue) => {
      const parsed = v.safeParse(valueSchema, at(describeAt(time), [...path, 'k']))
      if (parsed.success) return parsed.output
      structure.reshaped = true
      return before
    }
    const values: LottieValue[] = []
    for (const time of times) values.push(valueAt(time, values.at(-1) ?? property.k))
    const inside = (index: number, share: number) => {
      const [start, end] = [times[index], times[index + 1]]
      return valueAt(start + (end - start) * share, values[index])
    }
    // A stretch is still when its ends and the points inside it agree: tracks that cancel out at
    // its ends may still move the value between them.
    const still = (index: number) =>
      same(values[index], values[index + 1]) &&
      CHECKS.every((share) => same(inside(index, share), values[index]))
    if (times.slice(0, -1).every((_, index) => still(index))) continue
    const keyframes: LottieKeyframe[] = []
    for (let index = 0; index < times.length - 1; index++) {
      const [start, end] = [times[index], times[index + 1]]
      const [from, to] = [values[index], values[index + 1]]
      if (still(index)) {
        keyframes.push(keyframe(frame(start), from, LINEAR))
        continue
      }
      const a = numbers(from)
      const b = numbers(to)
      // Contours with different vertices cannot ease into each other: the value changes at the end.
      if (a.shape !== b.shape) {
        structure.reshaped = true
        keyframes.push(keyframe(frame(start), from, { kind: 'hold' }))
        continue
      }
      const checks = CHECKS.map((share) => ({
        share,
        values: numbers(inside(index, share)).values
      }))
      const candidates = uniqWith(easings(start, end), isEqual)
      const ease =
        checks.every((check) => check.values.length === a.values.length) &&
        fitStretch(candidates, a.values, b.values, checks, !isBezier(from))
      if (ease) {
        keyframes.push(keyframe(frame(start), from, ease))
        continue
      }
      const sampled = sampledKeyframes({ start, end, from, to, frameRate, valueAt })
      if (sampled.some((key) => key.h === 1)) structure.reshaped = true
      appendAll(keyframes, sampled)
    }
    keyframes.push(keyframe(frame(times[times.length - 1]), values[values.length - 1], null))
    Object.assign(property, { a: 1, k: keyframes })
  }
  return { description: result, reshaped: structure.reshaped }
}

/**
 * Keyframes for a stretch no easing draws, from its start up to its end: samples taken through
 * it, straight between those it needs. The frame before its end is always among them, so a value
 * that holds and then jumps, on one axis while another moves, holds through every frame first.
 */
function sampledKeyframes({
  start,
  end,
  from,
  to,
  frameRate,
  valueAt
}: {
  start: number
  end: number
  from: LottieValue
  to: LottieValue
  frameRate: number
  valueAt: (time: number, before: LottieValue) => LottieValue
}): LottieKeyframe[] {
  const steps = Math.max(2, Math.ceil((end - start) * MOTION_SAMPLES_PER_SECOND))
  const lastFrame = end - 1 / frameRate
  const times = uniq([
    ...Array.from({ length: steps + 1 }, (_, step) => start + ((end - start) * step) / steps),
    ...(lastFrame > start ? [lastFrame] : [])
  ]).sort((a, b) => a - b)
  const shape = numbers(from).shape
  // The ends are the stretch's own values; samples between are taken.
  const run = times.map((time) => {
    let value = time === start ? from : valueAt(time, from)
    if (time === end) value = to
    return { time, value, numbers: numbers(value).values }
  })
  const sameShape = run.every((sample) => numbers(sample.value).shape === shape)
  const kept = sameShape ? simplifiedSamples(run) : run
  // A sample eases into the next only when their contours match; one that does not holds until
  // it, as a spring overshooting a corner's radius past nothing drops and regains a vertex.
  return kept
    .slice(0, -1)
    .map((sample, index) =>
      keyframe(
        sample.time * frameRate,
        sample.value,
        numbers(sample.value).shape === numbers(kept[index + 1].value).shape
          ? LINEAR
          : { kind: 'hold' }
      )
    )
}
