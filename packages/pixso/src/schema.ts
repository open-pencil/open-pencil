import * as v from 'valibot'

export const pixsoVersionSchema = v.object({
  app_version: v.pipe(v.string(), v.nonEmpty()),
  kiwi_version: v.pipe(v.string(), v.nonEmpty())
})

export type PixsoVersion = v.InferOutput<typeof pixsoVersionSchema>
