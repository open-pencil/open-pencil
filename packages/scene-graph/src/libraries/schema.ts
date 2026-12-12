import * as v from 'valibot'

import type { EnabledLibraryBinding, LibraryAssetRecord, LibraryLocation } from '../types'

const textSchema = v.pipe(v.string(), v.nonEmpty(), v.maxLength(2048))

export const libraryLocationSchema: v.GenericSchema<unknown, LibraryLocation> = v.variant('kind', [
  v.object({ kind: v.literal('file'), path: textSchema }),
  v.object({
    kind: v.literal('bucket'),
    endpoint: textSchema,
    bucket: textSchema,
    documentId: textSchema
  }),
  v.object({ kind: v.literal('cloud'), origin: textSchema, workspaceId: textSchema }),
  v.object({ kind: v.literal('community') })
])

export const libraryAssetRecordSchema: v.GenericSchema<unknown, LibraryAssetRecord> = v.object({
  key: v.string(),
  type: v.picklist(['COMPONENT', 'COMPONENT_SET', 'STYLE', 'VARIABLE_COLLECTION']),
  name: v.string(),
  description: v.optional(v.string(), ''),
  contentHash: v.string()
})

/**
 * A library a document enables. A location or asset list that fails to read is dropped and the
 * binding kept, as the document still draws from the copies it holds.
 */
export const enabledLibraryBindingSchema: v.GenericSchema<unknown, EnabledLibraryBinding> = v.pipe(
  v.object({
    libraryId: v.string(),
    revisionId: v.string(),
    enabled: v.optional(v.unknown()),
    name: v.optional(v.unknown()),
    location: v.optional(v.unknown()),
    assets: v.optional(v.unknown())
  }),
  v.transform(({ libraryId, revisionId, enabled, name, location, assets }) => {
    const binding: EnabledLibraryBinding = { libraryId, revisionId, enabled: enabled === true }
    if (typeof name === 'string' && name) binding.name = name
    const placed = v.safeParse(libraryLocationSchema, location)
    if (placed.success) binding.location = placed.output
    const listed = v.safeParse(v.array(libraryAssetRecordSchema), assets)
    if (listed.success) binding.assets = listed.output
    return binding
  })
)
