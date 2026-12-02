import * as v from 'valibot'

import { guidSchema } from '../slides/schema'

const colorSchema = v.object({ r: v.number(), g: v.number(), b: v.number(), a: v.number() })
const vectorSchema = v.object({ x: v.number(), y: v.number() })

/** A keyframe's value as a file stores it: the field matching its type is set. */
export const keyframeValueSchema = v.looseObject({
  valueType: v.optional(v.string()),
  value: v.optional(
    v.looseObject({
      floatValue: v.optional(v.number()),
      colorValue: v.optional(colorSchema),
      vectorValue: v.optional(vectorSchema),
      boolValue: v.optional(v.boolean())
    })
  )
})

const easingDataSchema = v.looseObject({
  easingType: v.optional(v.string()),
  easingValue: v.optional(v.looseObject({}))
})

/** A `KEYFRAME` record: its time in microseconds (absent at 0), value, and easing. */
export const keyframeRecordSchema = v.looseObject({
  type: v.literal('KEYFRAME'),
  timelinePosition: v.optional(v.union([v.bigint(), v.number()])),
  keyframeValue: v.optional(keyframeValueSchema),
  easingData: v.optional(easingDataSchema)
})

/** A `KEYFRAME_TRACK` record; its keyframes are its children. */
export const keyframeTrackRecordSchema = v.looseObject({
  type: v.literal('KEYFRAME_TRACK'),
  guid: guidSchema,
  keyframeOperation: v.optional(v.picklist(['SET', 'SCALE', 'OFFSET']))
})

/** The track a `KEYFRAME` expression's second argument names. */
export const keyframeTrackReferenceSchema = v.looseObject({
  value: v.looseObject({
    keyframeTrackParameterValue: v.looseObject({
      parameters: v.array(
        v.looseObject({
          value: v.optional(
            v.looseObject({
              manual: v.optional(
                v.looseObject({
                  keyframeTrackId: v.looseObject({ guid: v.optional(guidSchema) })
                })
              )
            })
          )
        })
      )
    })
  })
})
