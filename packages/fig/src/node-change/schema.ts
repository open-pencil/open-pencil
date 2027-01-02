import * as v from 'valibot'

export const guidSchema = v.object({ sessionID: v.number(), localID: v.number() })
