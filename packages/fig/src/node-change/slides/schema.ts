import * as v from 'valibot'

export const guidSchema = v.object({ sessionID: v.number(), localID: v.number() })

/** A record's reference to a variable; only an alias names one. */
export const variableDataSchema = v.looseObject({
  dataType: v.optional(v.string()),
  value: v.optional(
    v.looseObject({ alias: v.optional(v.looseObject({ guid: v.optional(guidSchema) })) })
  )
})

/** How long an action's motion takes and how it eases, each beside the variable it follows. */
export const motionEntries = {
  transitionDuration: v.optional(v.number(), 0),
  easingType: v.optional(v.string()),
  easingFunction: v.optional(v.array(v.number())),
  transitionDurationVar: v.optional(variableDataSchema),
  easingVar: v.optional(variableDataSchema)
}
