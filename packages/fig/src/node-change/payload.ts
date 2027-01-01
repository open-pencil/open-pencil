import { isRecord } from '@open-pencil/std/records'

import { isBlobIndexField } from './blobs'
import type { FigBlobTable } from './blobs'
import { STACK_ALIGNMENT_VALUES } from './layout-values'

/**
 * A record's values as a layer keeps them between reading its file and writing one: a blob index
 * means nothing outside the message it was read from, so each is kept as the bytes it named and
 * added to the blobs of the message it is written into.
 */
interface PreservedFigmaBlob {
  __openPencilFigmaBlob: Uint8Array
}

/** A kept blob as a layer may hold it: its bytes, or an object of them by index. */
interface SavedFigmaBlob {
  __openPencilFigmaBlob?: Uint8Array | Record<string, number>
}

function blobBytes(blob: Uint8Array | Record<string, number>): Uint8Array {
  return blob instanceof Uint8Array ? blob : new Uint8Array(Object.values(blob))
}

/** `value` with each blob index it holds replaced by the bytes the index names in `blobs`. */
export function preserveFigmaPayloadBlobs(value: unknown, blobs: Uint8Array[]): unknown {
  if (value instanceof Uint8Array) return value
  if (Array.isArray(value)) return value.map((item) => preserveFigmaPayloadBlobs(item, blobs))
  if (!value || typeof value !== 'object') return value
  const result: Record<string, unknown> = {}
  for (const [key, child] of Object.entries(value)) {
    if (isBlobIndexField(key) && typeof child === 'number') {
      const blob: unknown = blobs[child]
      result[key] =
        blob == null
          ? child
          : ({
              __openPencilFigmaBlob: blobBytes(blob as Uint8Array | Record<string, number>)
            } satisfies PreservedFigmaBlob)
    } else {
      result[key] = preserveFigmaPayloadBlobs(child, blobs)
    }
  }
  return result
}

const VARIABLE_MAP_FIELDS = new Set(['variableConsumptionMap', 'parameterConsumptionMap'])
const PAINT_VARIABLE_FIELDS = new Set(['colorVar', 'opacityVar'])

const SUPPORTED_VARIABLE_DATA_TYPES = new Set([
  'BOOLEAN',
  'FLOAT',
  'STRING',
  'ALIAS',
  'COLOR',
  'SYMBOL_ID',
  'TEXT_DATA',
  'PROP_REF'
])

interface VariableMap {
  entries?: unknown[]
}

interface VariableMapEntry {
  variableData?: { dataType?: string; value?: { propRefValue?: unknown } }
}

function isVariableMap(value: unknown): value is VariableMap {
  return isRecord(value) && 'entries' in value
}

/** The data of an entry in a variable map, when the entry is an object. */
function variableData(entry: unknown): VariableMapEntry['variableData'] {
  return isRecord(entry) ? (entry as VariableMapEntry).variableData : undefined
}

function isSupportedVariableMapEntry(entry: unknown): boolean {
  const data = variableData(entry)
  const dataType = data?.dataType
  return (
    (typeof dataType === 'string' && SUPPORTED_VARIABLE_DATA_TYPES.has(dataType)) ||
    !!data?.value?.propRefValue
  )
}

function isPropRefVariableMapEntry(entry: unknown): boolean {
  const data = variableData(entry)
  return data?.dataType === 'PROP_REF' || !!data?.value?.propRefValue
}

export interface MaterializeFigmaPayloadOptions {
  includePaintVariables?: boolean
  includeVariableMaps?: boolean
}

function materializeVariableMap(
  value: unknown,
  blobs: FigBlobTable,
  options: MaterializeFigmaPayloadOptions
): unknown {
  if (!isVariableMap(value)) return undefined
  const kept = options.includeVariableMaps ? isSupportedVariableMapEntry : isPropRefVariableMapEntry
  const entries = value.entries?.filter(kept) ?? []
  if (entries.length === 0) return undefined
  return { entries: entries.map((entry) => materializeFigmaPayload(entry, blobs, options)) }
}

function normalizeValue(key: string, value: unknown): unknown {
  const normalize = Object.hasOwn(STACK_ALIGNMENT_VALUES, key)
    ? STACK_ALIGNMENT_VALUES[key]
    : undefined
  return normalize && typeof value === 'string' ? normalize(value) : value
}

/**
 * `value` as a record is written with it: each kept blob added to `blobs` and named by its index
 * there, and the variable references a caller did not ask for left out.
 */
export function materializeFigmaPayload(
  value: unknown,
  blobs: FigBlobTable,
  options: MaterializeFigmaPayloadOptions = {}
): unknown {
  if (value instanceof Uint8Array) return value
  if (Array.isArray(value))
    return value.map((item) => materializeFigmaPayload(item, blobs, options))
  if (!value || typeof value !== 'object') return value
  if ('__openPencilFigmaBlob' in value) {
    return blobs.add(blobBytes((value as SavedFigmaBlob).__openPencilFigmaBlob ?? {}))
  }

  const materialized: Record<string, unknown> = {}
  for (const [key, child] of Object.entries(value)) {
    if (PAINT_VARIABLE_FIELDS.has(key) && !options.includePaintVariables) continue
    if (VARIABLE_MAP_FIELDS.has(key)) {
      const variableMap = materializeVariableMap(child, blobs, options)
      if (variableMap !== undefined) materialized[key] = variableMap
      continue
    }
    materialized[key] = normalizeValue(key, materializeFigmaPayload(child, blobs, options))
  }
  return materialized
}

/** Everything of a record a layer kept, as a record is written with it. */
export const WHOLE_FIGMA_PAYLOAD: MaterializeFigmaPayloadOptions = {
  includePaintVariables: true,
  includeVariableMaps: true
}
