import * as v from 'valibot'

import { motionSpecSchema } from '../variables/schema'
import { MOTION_PRESET_KINDS } from './presets'

const finiteSchema = v.pipe(v.number(), v.finite())
/** An easing as a transition's is written: CSS, a name, as stored, or an Easing variable. */
export const easingSpecSchema = motionSpecSchema.entries.easing

/**
 * A keyframe as scripts and JSX write it: when, in seconds, the value it reaches (a number, a
 * color such as `#3366FF`, an `{ x, y }` pair, or a switch), and how the stretch arriving at it
 * eases, as a transition's easing is written.
 */
export const keyframeSpecSchema = v.object({
  time: v.pipe(finiteSchema, v.minValue(0)),
  value: v.union([
    finiteSchema,
    v.string(),
    v.object({ x: finiteSchema, y: finiteSchema }),
    v.boolean()
  ]),
  easing: easingSpecSchema
})
export type KeyframeSpec = v.InferOutput<typeof keyframeSpecSchema>

/**
 * A field's keyframes, or with how they meet the field's own value: `set` replaces it, `offset`
 * adds to it, `scale` multiplies it. Without one, a field takes the operation Figma gives it.
 */
export const keyframeTrackSpecSchema = v.union([
  v.array(keyframeSpecSchema),
  v.object({
    operation: v.picklist(['set', 'offset', 'scale']),
    keyframes: v.array(keyframeSpecSchema)
  })
])
export type KeyframeTrackSpec = v.InferOutput<typeof keyframeTrackSpecSchema>

/**
 * A layer's keyframes by what they animate: a layer field (`opacity`), a motion field by its
 * name (`translationX`, `rotation`, `scale`), or a paint's or effect's field by its address
 * (`fills/0/color`, `effects/0/radius`).
 */
export const keyframesSpecSchema = v.record(v.string(), keyframeTrackSpecSchema)
export type KeyframesSpec = v.InferOutput<typeof keyframesSpecSchema>

/** How a frame's timeline plays, each setting left out keeping its default. */
export const timelineSpecSchema = v.object({
  duration: v.optional(v.pipe(finiteSchema, v.gtValue(0))),
  autoplay: v.optional(v.boolean()),
  loop: v.optional(v.boolean()),
  muted: v.optional(v.boolean())
})
export type TimelineSpec = v.InferOutput<typeof timelineSpecSchema>

/**
 * A preset a layer applies: its kind, when it starts in seconds, and the settings it changes
 * from the preset's defaults, an easing written as a transition's is.
 */
export const presetSpecSchema = v.object({
  kind: v.picklist(MOTION_PRESET_KINDS),
  offset: v.optional(v.pipe(finiteSchema, v.minValue(0))),
  settings: v.optional(v.record(v.string(), v.unknown()))
})
export type PresetSpec = v.InferOutput<typeof presetSpecSchema>
