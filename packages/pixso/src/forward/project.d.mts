import type { RuntimeMessage } from '@open-pencil/kiwi/schema-runtime'

import type { PixsoArchive } from '../index'
import type { SlotMapping } from './fig/slot/lower.mjs'
import type { FigSource } from './index'
import type { AddressBook } from './paths.mjs'
import type { TargetSchema } from './target-schema'

interface Audit {
  mapped: Record<string, number>
  limitations: Record<string, number>
  errors: Record<string, number>
  examples: Record<string, string>
  pathStats: AddressBook['stats']
  blobs: { source: number; used: number; glyphs: number; target: number }
}
interface Options {
  diagnostic?: boolean
  mappings?: readonly SlotMapping[]
}

export function project(
  source: FigSource,
  paths: AddressBook,
  target: TargetSchema,
  options?: Options & { review?: false }
): {
  archive: PixsoArchive & { message: RuntimeMessage & { pixsoNodes: RuntimeMessage[] } }
  audit: Audit
}
export function project(
  source: FigSource,
  paths: AddressBook,
  target: TargetSchema,
  options: Options & { review: true }
): { audit: Audit }
