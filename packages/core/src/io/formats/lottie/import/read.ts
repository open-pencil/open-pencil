import * as v from 'valibot'

import { isRecord } from '@open-pencil/std/records'

/**
 * Reading what a Lottie file says, as files of every Bodymovin version write it: a property is
 * either one value or keyframes, values come bare or in a list, and a keyframe without a value
 * of its own takes the end value of the one before, as files before 5.0 write them.
 */

const numberSchema = v.pipe(v.number(), v.finite())
const numbersSchema = v.array(numberSchema)
const pointSchema = v.tuple([numberSchema, numberSchema])

/** A contour as Lottie writes it: its vertices, each vertex's tangents relative to it, and whether it closes. */
const bezierSchema = v.looseObject({
  c: v.optional(v.boolean()),
  v: v.array(pointSchema),
  i: v.array(pointSchema),
  o: v.array(pointSchema)
})

export type Point = v.InferOutput<typeof pointSchema>
export type Bezier = v.InferOutput<typeof bezierSchema>

/** A keyframe's tangent: one coordinate for every dimension, or one for all. */
const tangentSchema = v.looseObject({
  x: v.union([numberSchema, numbersSchema]),
  y: v.union([numberSchema, numbersSchema])
})

export type Tangent = v.InferOutput<typeof tangentSchema>

/** A keyframe: when it is, in frames, what it reaches, and how the stretch after it eases. */
export interface Key {
  frame: number
  value: unknown
  out?: Tangent
  in?: Tangent
  hold: boolean
  /**
   * A position keyframe's spatial tangents, relative to it and to the next keyframe's value,
   * which curve the path to the next keyframe; absent for a straight one.
   */
  spatial?: { out: number[]; in: number[] }
}

export type Property = { animated: false; value: unknown } | { animated: true; keys: Key[] }

const keyframeSchema = v.looseObject({
  t: numberSchema,
  s: v.optional(v.unknown()),
  e: v.optional(v.unknown()),
  o: v.optional(tangentSchema),
  i: v.optional(tangentSchema),
  h: v.optional(v.number()),
  to: v.optional(numbersSchema),
  ti: v.optional(numbersSchema)
})

const isKeyframes = (value: unknown): value is unknown[] =>
  Array.isArray(value) && value.length > 0 && v.is(keyframeSchema, value[0])

const curves = (tangent: number[] | undefined) => tangent?.some((value) => value !== 0) ?? false

/** A property as a file writes it; null for anything that is not one. */
export function readProperty(raw: unknown): Property | null {
  if (!isRecord(raw) || !('k' in raw)) return null
  if (!isKeyframes(raw.k)) return { animated: false, value: raw.k }
  const frames = raw.k.filter((key) => v.is(keyframeSchema, key))
  const keys = frames.map((key, index): Key => {
    const before = index > 0 ? frames[index - 1] : undefined
    return {
      frame: key.t,
      value: key.s ?? before?.e,
      out: key.o,
      in: key.i,
      hold: key.h === 1,
      ...((curves(key.to) || curves(key.ti)) && {
        spatial: { out: key.to ?? [0, 0], in: key.ti ?? [0, 0] }
      })
    }
  })
  const valued = keys.filter((key) => key.value !== undefined)
  if (valued.length === 0) return null
  return valued.length === 1
    ? { animated: false, value: valued[0].value }
    : { animated: true, keys: valued }
}

/** A value as a number: a bare one, or the first of a list, as keyframes wrap them. */
export function asNumber(value: unknown): number | null {
  if (v.is(numberSchema, value)) return value
  if (Array.isArray(value) && v.is(numberSchema, value[0])) return value[0]
  return null
}

/** A value as `length` numbers, or null. */
export function asNumbers(value: unknown, length: number): number[] | null {
  if (!v.is(numbersSchema, value) || value.length < length) return null
  return value.slice(0, length)
}

/** A value as a list of numbers, however many it holds. */
export function asNumberList(value: unknown): number[] | null {
  return v.is(numbersSchema, value) ? value : null
}

/** A value as a contour: a bare one, or the first of a list, as keyframes wrap them. */
export function asBezier(value: unknown): Bezier | null {
  if (v.is(bezierSchema, value)) return value
  if (Array.isArray(value) && v.is(bezierSchema, value[0])) return value[0]
  return null
}

/** What a property holds at rest, the first frame: its one value or its first keyframe's. */
export function restValue(property: Property): unknown {
  return property.animated ? property.keys[0].value : property.value
}

/** A property's rest value read by `read`, or `fallback` for a property a file leaves out. */
export function restOf<T>(raw: unknown, read: (value: unknown) => T | null, fallback: T): T {
  const property = readProperty(raw)
  return (property && read(restValue(property))) ?? fallback
}

/** Whether a property changes over the timeline. */
export function isAnimated(raw: unknown): boolean {
  return readProperty(raw)?.animated === true
}

/** A name a file gives, such as a layer's, or `fallback` for one it leaves out. */
export const nameOf = (value: unknown, fallback: string): string =>
  typeof value === 'string' ? value : fallback

/** A value as a pair of numbers, as positions, sizes, and anchors are written. */
export const asPair = (value: unknown) => asNumbers(value, 2)
