import * as v from 'valibot'

import { DEFAULT_FRAME_HEADER, normalizeFrameHeader } from './layout'

const storedEntriesSchema = v.fallback(v.array(v.unknown()), () => [])

/** A stored frame header, completed with the entries it does not know. */
export const frameHeaderSchema = v.fallback(
  v.pipe(
    v.object({
      marks: storedEntriesSchema,
      actions: storedEntriesSchema,
      hidden: storedEntriesSchema,
      onHover: v.optional(v.array(v.unknown()))
    }),
    v.transform((stored) => normalizeFrameHeader(stored))
  ),
  () => structuredClone(DEFAULT_FRAME_HEADER)
)
