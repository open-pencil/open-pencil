import { deflateSync, inflateSync } from 'fflate'

import { figmaSchema } from '@open-pencil/kiwi/fig'
import {
  ByteBuffer,
  decodeBinarySchema,
  encodeBinarySchema,
  widenSchema,
  type Schema
} from '@open-pencil/kiwi/schema-runtime'

/**
 * The schema a write into a `.fig` file encodes with and embeds, decoded and deflated. A file's
 * schema lacks what Figma had not shipped when it was saved and what only OpenPencil writes, such
 * as `StackJustify.SPACE_BETWEEN` in an older file or keyframe records before Figma Motion, so it
 * takes those from OpenPencil's (`widenSchema`). The writer cannot know which values an edit will
 * need before it encodes, so the file always takes all of them: a file from Figma gets OpenPencil's
 * additions on every save, and only a file that lacks nothing, such as one OpenPencil wrote, keeps
 * its bytes.
 */
export function figWriteSchema(schemaDeflated: Uint8Array): {
  schema: Schema
  deflated: Uint8Array
} {
  const file = decodeBinarySchema(new ByteBuffer(inflateSync(schemaDeflated)))
  const widened = widenSchema(file, figmaSchema)
  if (!widened) return { schema: file, deflated: schemaDeflated }
  return { schema: widened, deflated: deflateSync(encodeBinarySchema(widened)) }
}
