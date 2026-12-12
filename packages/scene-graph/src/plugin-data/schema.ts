import * as v from 'valibot'

export const lintIgnoreSchema = v.object({
  nodeId: v.pipe(v.string(), v.nonEmpty(), v.maxLength(64)),
  ruleId: v.pipe(v.string(), v.nonEmpty(), v.maxLength(128))
})
