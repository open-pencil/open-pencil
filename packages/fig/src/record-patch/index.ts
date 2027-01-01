import type { GUID } from '@open-pencil/kiwi/fig'
import type { NodeChange } from '@open-pencil/kiwi/fig/codec'
import {
  buildFigKiwi,
  type FigDataCompressor,
  type FigFileKind
} from '@open-pencil/kiwi/fig/container'
import { stringToGuid } from '@open-pencil/kiwi/fig/guid'
import {
  ByteBuffer,
  compileSchema,
  type RuntimeCodec,
  type RuntimeMessage,
  type Schema
} from '@open-pencil/kiwi/schema-runtime'

import { readFigArchiveParts, streamFigArchive, type FigImageEntry } from '../archive'
import { figWriteSchema } from '../archive/kiwi-schema'
import type { ComponentNeeds } from '../document/component/needs'
import { createResourceResolver, duplicateResourceIds } from '../document/resource-reference'
import {
  collectionModeIds,
  isModeledVariableType,
  variableCollectionId
} from '../document/variables'
import { mapBlobIndices } from '../node-change/blobs'
import { guidKey } from './entry'
import { mergeRecords, type FigRecordPatch } from './merge'
import { assertOpenableRecords } from './openable'
import { scanMessage } from './scan'
import { withFigmaTextBinding } from './text-binding'

export {
  entryPathKey,
  type FigEntryListPatch,
  type FigEntryPatch,
  type FigRecordFieldPatch
} from './fields'
export { patchFigRecords, type FigRecordPatch } from './merge'
export { assertOpenableRecords } from './openable'
export {
  figArchiveComponentUsePages,
  figArchiveRecordPages,
  figComponentUsePages,
  figRecordPages
} from './pages'

/** Archive facts a patch is built against: where new blob indices and new GUIDs start. */
/** A variable record the reader left out, with the collection it names as the reader finds it. */
export interface FigUnreadVariable {
  record: NodeChange
  /** Absent when the record names no collection the file holds. */
  collectionId?: string
}

export interface FigArchiveRecordInfo {
  /** Record identities on every page, including pages not materialized in the graph. */
  recordIds: string[]
  /** What loading the pages not loaded yet still builds, which a delete asks. */
  componentNeeds: ComponentNeeds
  blobCount: number
  /** Above every local ID the archive uses with session 0 or 1, the sessions new GUIDs take. */
  nextLocalId: number
  imageHashes: string[]
  /** The document record's GUID, as `session:local`. */
  documentId: string | null
  /** Whether records share a GUID, so a save writes the archive without the repeats. */
  repeatsRecords: boolean
  /**
   * Variable records the reader leaves out of the document, such as one of a type OpenPencil does
   * not model; a save writes them back as they are.
   */
  unreadVariables: FigUnreadVariable[]
  /**
   * Styles, variables, and collections past the first of a library key and version, which the
   * document makes its own on opening (`duplicateResourceIds`). Remove in 0.19.
   */
  duplicateResources: string[]
  /**
   * The slot content frames the file keeps and the records below them, for a save that writes
   * an instance's slot assignment without the layers to show its content.
   */
  slotContent: FigSlotContent
}

/** Records kept apart from the archive, with the blobs they cite, which their indices number. */
export interface FigSlotContent {
  records: NodeChange[]
  blobs: Uint8Array[]
}

export interface FigPatchedArchiveInput {
  thumbnailPNG: Uint8Array
  metaJSON: string
  /** Images the archive does not hold yet. */
  images: FigImageEntry[]
  /** The zstd level the document data is written at; the archive is read whatever it used. */
  compressionLevel?: number
  /** A design file or a FigJam board; the archive's own kind when omitted. */
  kind?: FigFileKind
}

function isGuidLike(value: object): value is GUID {
  return (
    'sessionID' in value &&
    'localID' in value &&
    typeof value.sessionID === 'number' &&
    typeof value.localID === 'number'
  )
}

/** Every GUID an archive embeds, record identities and references alike. */
function highestLocalId(records: readonly NodeChange[]): number {
  let highest = 0
  const visit = (value: unknown): void => {
    if (!value || typeof value !== 'object' || ArrayBuffer.isView(value)) return
    if (Array.isArray(value)) {
      for (const item of value) visit(item)
      return
    }
    if (isGuidLike(value) && (value.sessionID === 0 || value.sessionID === 1))
      highest = Math.max(highest, value.localID)
    for (const item of Object.values(value)) visit(item)
  }
  visit(records)
  return highest
}

export function figArchiveRecordInfo(archive: {
  records: readonly NodeChange[]
  /** The variable and collection records, whole; `records` may hold only their headers. */
  resources: readonly NodeChange[]
  slotContent: readonly NodeChange[]
  blobs: readonly Uint8Array[]
  imageHashes: readonly string[]
  componentNeeds: ComponentNeeds
}): FigArchiveRecordInfo {
  const recordIds = archive.records.flatMap((record) => guidKey(record.guid) ?? [])
  return {
    recordIds,
    componentNeeds: archive.componentNeeds,
    repeatsRecords: new Set(recordIds).size < recordIds.length,
    blobCount: archive.blobs.length,
    nextLocalId: highestLocalId(archive.records) + 1,
    imageHashes: [...archive.imageHashes],
    documentId: guidKey(archive.records.find((record) => record.type === 'DOCUMENT')?.guid) ?? null,
    slotContent: withCitedBlobs(archive.slotContent, archive.blobs),
    unreadVariables: unreadVariables(archive.resources),
    duplicateResources: duplicateResourceIds(archive.records)
  }
}

/** Records with the archive blobs they cite, renumbered from 0 in the order they are cited. */
function withCitedBlobs(
  records: readonly NodeChange[],
  archiveBlobs: readonly Uint8Array[]
): FigSlotContent {
  const cited = new Map<number, number>()
  const blobs: Uint8Array[] = []
  const renumbered = records.map((record) =>
    mapBlobIndices(record, (index) => {
      const known = cited.get(index)
      if (known !== undefined) return known
      cited.set(index, blobs.length)
      blobs.push(archiveBlobs[index] ?? new Uint8Array())
      return blobs.length - 1
    })
  )
  return { records: renumbered, blobs }
}

function unreadVariables(resources: readonly NodeChange[]): FigUnreadVariable[] {
  const resolve = createResourceResolver(resources)
  const modesOf = collectionModeIds(resources)
  return resources
    .filter(
      (record) => record.type === 'VARIABLE' && !isModeledVariableType(record.variableResolvedType)
    )
    .map((record) => {
      const collectionId = variableCollectionId(record, resolve, modesOf)
      return collectionId ? { record, collectionId } : { record }
    })
}

function varUint(value: number): Uint8Array {
  const bb = new ByteBuffer()
  bb.writeVarUint(value)
  return bb.toUint8Array().slice()
}

function encoded(codec: RuntimeCodec, type: string, value: unknown): Uint8Array {
  const bb = new ByteBuffer()
  codec.schema.encode(codec.schema.definition(type), value as RuntimeMessage, bb)
  return bb.toUint8Array().slice()
}

function concat(chunks: readonly Uint8Array[]): Uint8Array {
  let length = 0
  for (const chunk of chunks) length += chunk.byteLength
  const result = new Uint8Array(length)
  let offset = 0
  for (const chunk of chunks) {
    result.set(chunk, offset)
    offset += chunk.byteLength
  }
  return result
}

/**
 * The archive's message with the patch applied, in `messageSchema`, which its records must read
 * the same in. Untouched records and blobs are copied as the bytes they are, and only written
 * records and those whose text binding Figma does not follow are encoded.
 */
export function patchFigMessage(
  messageSchema: Schema,
  dataRaw: Uint8Array,
  patch: FigRecordPatch
): Uint8Array {
  const codec = compileSchema(messageSchema)
  const { schema } = codec
  const scanned = scanMessage(codec, dataRaw)
  const recordsPart = scanned.parts.find((part) => part.kind === 'records')
  if (recordsPart?.kind !== 'records') throw new Error('The archive has no records')
  const recordType = recordsPart.type
  const decode = (bytes: Uint8Array): NodeChange =>
    schema.decode(schema.definition(recordType), new ByteBuffer(bytes))
  const records = scanned.records.map((entry) =>
    entry.bindsPropertyTextAsString
      ? { ...entry, value: encoded(codec, recordType, withFigmaTextBinding(decode(entry.value))) }
      : entry
  )
  const merged = mergeRecords(records, patch, decode)
  assertOpenableRecords(
    merged.map(({ id, type, deleted, parentIndex }) => ({
      guid: id === undefined ? undefined : stringToGuid(id),
      type,
      phase: deleted ? 'REMOVED' : undefined,
      parentIndex
    }))
  )
  const blobs = (type: string) => [
    ...scanned.blobs,
    ...patch.blobs.map((bytes) => encoded(codec, type, { bytes }))
  ]
  // Appended one by one: a document's records are far more than a call can take as arguments.
  const chunks: Uint8Array[] = []
  const appendField = (fieldId: number, values: readonly Uint8Array[]) => {
    chunks.push(varUint(fieldId), varUint(values.length))
    for (const value of values) chunks.push(value)
  }
  for (const part of scanned.parts) {
    if (part.kind === 'bytes') chunks.push(part.bytes)
    else if (part.kind === 'blobs') appendField(part.fieldId, blobs(part.type))
    else
      appendField(
        part.fieldId,
        merged.map((entry) =>
          entry.value instanceof Uint8Array ? entry.value : encoded(codec, part.type, entry.value)
        )
      )
  }
  if (!scanned.hasBlobs && patch.blobs.length > 0) {
    const field = schema.definition('Message').fields.find((entry) => entry.name === 'blobs')
    if (!field?.definition) throw new Error('The archive schema has no blobs')
    appendField(field.id, blobs(field.definition.name))
  }
  chunks.push(varUint(0))
  return concat(chunks)
}

/**
 * The archive with the patch applied, in the archive's own schema with what its records need added
 * (`figWriteSchema`), written as its reader asks for it. The document is patched and compressed
 * before this returns; the archive's images then pass through as views of `bytes`, so a save
 * holds them once.
 */
export function patchFigArchive(
  bytes: ArrayBuffer,
  patch: FigRecordPatch,
  input: FigPatchedArchiveInput,
  compress?: FigDataCompressor
): ReadableStream<Uint8Array> {
  const parts = readFigArchiveParts(bytes)
  // Widening only adds types, fields, and enum values, so the records copied as bytes read the same.
  const schema = figWriteSchema(parts.schemaDeflated)
  const kiwiData = patchFigMessage(schema.schema, parts.dataRaw, patch)
  const archiveImages = new Set(parts.images.map(([hash]) => hash))
  return streamFigArchive({
    canvasFig: buildFigKiwi(
      schema.deflated,
      kiwiData,
      parts.figKiwiVersion,
      compress,
      input.kind ?? parts.kind
    ),
    thumbnailPNG: input.thumbnailPNG,
    metaJSON: input.metaJSON,
    images: [
      ...parts.images.map(([name, data]) => ({ name: `images/${name}`, data })),
      ...input.images.filter((image) => !archiveImages.has(image.name.replace(/^images\//, '')))
    ],
    videos: parts.videos
  })
}
