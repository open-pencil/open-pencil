import * as v from 'valibot'

import { RELATIVE_BASES, type RelativeSize } from '../types'
import { MAX_LAYOUT_LENGTH, MAX_RELATIVE_PERCENT } from './limits'

const relativeSizeEntries = {
  percent: v.pipe(v.number(), v.finite(), v.minValue(0), v.maxValue(MAX_RELATIVE_PERCENT)),
  basis: v.picklist(RELATIVE_BASES)
}

/** A relative size as tools, design JSX, and files give one. */
export const relativeSizeSchema: v.GenericSchema<unknown, RelativeSize> =
  v.object(relativeSizeEntries)

/** A relative size with the size it laid out at when saved, which a file stores beside it. */
const savedRelativeSizeSchema = v.object({
  ...relativeSizeEntries,
  size: v.pipe(v.number(), v.finite(), v.minValue(0), v.maxValue(MAX_LAYOUT_LENGTH))
})

/** A layer's relative sizes as a `.fig` file keeps them, each with its saved size. */
export const savedRelativeSizesSchema = v.object({
  width: v.optional(savedRelativeSizeSchema),
  height: v.optional(savedRelativeSizeSchema)
})

export type SavedRelativeSizes = v.InferOutput<typeof savedRelativeSizesSchema>
