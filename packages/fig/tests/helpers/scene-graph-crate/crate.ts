import { isEqual, isPlainObject, union } from 'es-toolkit'
import * as v from 'valibot'

import { PackedReader } from '@open-pencil/scene-graph/packed'
import { repoPath } from '@open-pencil/test-support/paths'

/** The raw exports `packages/scene-graph/crate/src/wasm.rs` gives a host. */
interface SceneGraphCrateExports {
  memory: WebAssembly.Memory
  alloc(length: number): number
  read_variables(pointer: number, length: number): number
  read_bindings(pointer: number, length: number): number
  read_layers(pointer: number, length: number): number
  read_bound_layers(pointer: number, length: number): number
  read_trees(pointer: number, length: number): number
  pack_bound_layers(pointer: number, length: number): number
  pack_trees(pointer: number, length: number): number
  result(): number
  result_length(): number
}

let compiled: Promise<WebAssembly.Module> | undefined

/** The module `bun run build:wasm` in `packages/scene-graph` builds; `test:shadow` builds it first. */
function module(): Promise<WebAssembly.Module> {
  compiled ??= Bun.file(repoPath('packages/scene-graph/wasm/scene-graph.wasm'))
    .arrayBuffer()
    .then((bytes) => WebAssembly.compile(bytes))
  return compiled
}

type Reader =
  | 'read_variables'
  | 'read_bindings'
  | 'read_layers'
  | 'read_bound_layers'
  | 'read_trees'
  | 'pack_bound_layers'
  | 'pack_trees'

/** Whether an instance exports the crate's memory and the reader asked for, which an older build lacks. */
function isExports(
  value: WebAssembly.Exports,
  reader: Reader
): value is WebAssembly.Exports & SceneGraphCrateExports {
  return value.memory instanceof WebAssembly.Memory && typeof value[reader] === 'function'
}

/** Calls one of the crate's readers on a `.fig` file, in an instance of its own. */
async function call(file: Uint8Array, reader: Reader): Promise<Uint8Array<ArrayBuffer>> {
  const instance = await WebAssembly.instantiate(await module(), {})
  const crate = instance.exports
  if (!isExports(crate, reader)) throw new Error(`scene-graph.wasm does not export ${reader}`)
  const pointer = crate.alloc(file.length)
  new Uint8Array(crate.memory.buffer, pointer, file.length).set(file)
  const length = crate[reader](pointer, file.length)
  const result = new Uint8Array(
    crate.memory.buffer,
    crate.result(),
    length < 0 ? crate.result_length() : length
  ).slice()
  if (length < 0) throw new Error(new TextDecoder().decode(result))
  return result
}

/** What one of the crate's readers writes as JSON. */
export async function readWithCrate<T>(
  file: Uint8Array,
  reader: Exclude<Reader, `pack_${string}`>,
  schema: v.GenericSchema<unknown, T>
): Promise<T> {
  const text = new TextDecoder().decode(await call(file, reader))
  const parsed = v.safeParse(v.pipe(v.string(), v.parseJson(), schema), text)
  if (!parsed.success) throw new Error(`${reader} wrote an unexpected shape`)
  return parsed.output
}

/** Each piece's length is a 64-bit number, and the piece is padded to the next. */
const PIECE_ALIGNMENT = 8

/** Checks that the rows one of the crate's readers packs, piece by piece, hold what its JSON does. */
export async function expectSamePacked(
  file: Uint8Array,
  reader: Extract<Reader, `pack_${string}`>,
  read: readonly unknown[][]
): Promise<void> {
  const bytes = await call(file, reader)
  const lengths = new DataView(bytes.buffer)
  const packed = new PackedReader()
  let at = 0
  for (const [piece, expected] of read.entries()) {
    const length = Number(lengths.getBigUint64(at, true))
    at += PIECE_ALIGNMENT
    const rows = packed.read(bytes.subarray(at, at + length)).map(asJSON)
    at += Math.ceil(length / PIECE_ALIGNMENT) * PIECE_ALIGNMENT
    if (rows.length !== expected.length)
      throw new Error(`${reader} piece ${piece}: ${rows.length} rows, not ${expected.length}`)
    const apart = rows.findIndex((row, index) => !isEqual(row, asJSON(expected[index])))
    if (apart !== -1)
      throw new Error(
        `${reader} piece ${piece} row ${apart}: ${firstDifference(expected[apart], rows[apart])}`
      )
  }
  if (at !== bytes.length) throw new Error(`${reader} packed more pieces than it reads`)
}

function firstDifference(read: unknown, packed: unknown): string {
  if (!isPlainObject(read) || !isPlainObject(packed))
    return `${brief(read)}, packed ${brief(packed)}`
  const field = union(Object.keys(read), Object.keys(packed)).find(
    (key) => !isEqual(read[key], packed[key])
  )
  return `${field}: ${brief(field && read[field])}, packed ${brief(field && packed[field])}`
}

/** Bytes as the numbers `serde_json` writes them as, and numbers JSON lacks as null. */
const asJSON = (value: unknown): unknown =>
  JSON.parse(
    JSON.stringify(value, (_, inner: unknown) => (inner instanceof Uint8Array ? [...inner] : inner))
  )

const brief = (value: unknown) => (JSON.stringify(value) ?? 'nothing').slice(0, 200)

/** A difference between the TypeScript reader and the crate, as the comparisons report one. */
export const difference = (what: string, reader: unknown, crate: unknown) =>
  `${what}: reader ${brief(reader)}, crate ${brief(crate)}`
