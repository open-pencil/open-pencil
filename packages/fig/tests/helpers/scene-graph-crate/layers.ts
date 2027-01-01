import { flatten, LENIENT } from '#fig-tests/helpers/fig-crate'
import { createArchiveDocumentReader } from '#fig/document/read'
import { nodeChangeToProps } from '#fig/node-change/index'
import { isEqual, isPlainObject, union } from 'es-toolkit'
import * as v from 'valibot'

import type { NodeChange } from '@open-pencil/kiwi/fig/codec'
import { appendAll } from '@open-pencil/std/arrays'

import { difference, expectSamePacked, readWithCrate } from './crate'
import { isOutlineField, sameOutlines } from './outlines'

const crateLayersSchema = v.object({
  pages: v.array(
    v.object({
      id: v.string(),
      layers: v.array(v.nullable(v.record(v.string(), v.unknown())))
    })
  )
})
export type CrateLayers = v.InferOutput<typeof crateLayersSchema>

/** The layer each record of a `.fig` file's pages makes, as the scene graph crate converts it. */
export function readLayersWithCrate(file: Uint8Array): Promise<CrateLayers> {
  return readWithCrate(file, 'read_layers', crateLayersSchema)
}

/** The layers a `.fig` file opens as, showing their bound values, as the scene graph crate reads them. */
export async function readBoundLayersWithCrate(file: Uint8Array): Promise<CrateLayers> {
  const read = await readWithCrate(file, 'read_bound_layers', crateLayersSchema)
  // Packed, they hold the same, but for the records that make no layer.
  const made = read.pages.map(({ layers }) => layers.filter((layer) => layer !== null))
  await expectSamePacked(file, 'pack_bound_layers', made)
  return read
}

/**
 * The fields the crate does not convert yet; a field it starts converting must leave this list. A
 * grid cell names tracks of the grid around the layer, which its own record does not hold.
 */
export const NOT_CONVERTED: ReadonlySet<string> = new Set([
  'gridPosition',
  'interactions',
  'source'
])

/** Fields the two compute with their own sine and arctangent, which may round the last bit apart. */
const TRIGONOMETRIC: ReadonlySet<string> = new Set(['x', 'y', 'rotation', 'skew'])

const TRIGONOMETRIC_TOLERANCE = 1e-9

export function sameField(field: string, reader: unknown, crate: unknown): boolean {
  if (TRIGONOMETRIC.has(field) && typeof reader === 'number' && typeof crate === 'number')
    return Math.abs(reader - crate) <= TRIGONOMETRIC_TOLERANCE
  return isEqual(reader, crate)
}

/**
 * A value as it reads back from JSON: without undefined fields, -0 as 0, and a blob as its index
 * in the document, which is how the crate names one.
 */
const asJSON = (value: unknown, blobs?: ReadonlyMap<unknown, number>): unknown =>
  JSON.parse(
    JSON.stringify(value, (_, inner: unknown) =>
      inner instanceof Uint8Array ? (blobs?.get(inner) ?? 'not a blob of the file') : inner
    )
  )

/**
 * Where a crate layer differs from the one the reader's conversion makes of the same record, and
 * how many of its fields were compared.
 */
export function layerDifference(
  record: NodeChange,
  sourceId: string,
  blobs: Uint8Array[],
  blobIndexes: ReadonlyMap<unknown, number>,
  crate: unknown
): { compared: number; differences: string[] } {
  const layer = nodeChangeToProps(record, blobs, 'occurrence')
  const expected = asJSON(layer, blobIndexes)
  const actual = asJSON(crate)
  if (!isPlainObject(expected) || !isPlainObject(actual))
    return { compared: 0, differences: [difference(`${sourceId} layer`, expected, actual)] }
  const differences: string[] = []
  let compared = 0
  for (const field of union(Object.keys(expected), Object.keys(actual))) {
    if (NOT_CONVERTED.has(field)) {
      if (field in actual) differences.push(`${field} is converted but listed as missing`)
      continue
    }
    compared++
    if (isOutlineField(field) && sameOutlines(layer[field] ?? [], actual[field], blobs)) continue
    if (!sameField(field, expected[field], actual[field]))
      differences.push(difference(`${sourceId} ${field}`, expected[field], actual[field]))
  }
  return { compared, differences }
}

/** The records of every page of a file, as the reader hands them to its conversion. */
export function readerLayers(file: Uint8Array) {
  const { reader, blobs } = createArchiveDocumentReader(new Uint8Array(file).buffer, new Set())
  const pages = reader.pages.map(({ id }) => ({
    id,
    layers: flatten(reader.selectPages(new Set([id])).readPage(id, LENIENT)).map(
      ({ layer }) => layer
    )
  }))
  return { pages, blobs }
}

/** `layerDifference` over every layer of every page of a file. */
export function layerDifferences(
  { pages, blobs }: ReturnType<typeof readerLayers>,
  crate: CrateLayers
): { compared: number; differences: string[] } {
  const pageIds = pages.map(({ id }) => id)
  const crateIds = crate.pages.map(({ id }) => id)
  if (!isEqual(pageIds, crateIds))
    return { compared: 0, differences: [difference('pages', pageIds, crateIds)] }
  const blobIndexes = new Map(blobs.map((blob, index) => [blob, index]))
  const differences: string[] = []
  let compared = 0
  for (const [index, { id, layers }] of pages.entries()) {
    const converted = crate.pages[index].layers
    if (layers.length !== converted.length) {
      differences.push(difference(`page ${id} layers`, layers.length, converted.length))
      continue
    }
    for (const [at, { properties, sourceId }] of layers.entries()) {
      const result = layerDifference(properties, sourceId, blobs, blobIndexes, converted[at])
      compared += result.compared
      appendAll(differences, result.differences)
    }
  }
  return { compared, differences }
}
