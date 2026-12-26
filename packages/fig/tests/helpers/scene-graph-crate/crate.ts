import * as v from 'valibot'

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

/** Whether an instance exports the crate's memory and the reader asked for, which an older build lacks. */
function isExports(
  value: WebAssembly.Exports,
  reader: Reader
): value is WebAssembly.Exports & SceneGraphCrateExports {
  return value.memory instanceof WebAssembly.Memory && typeof value[reader] === 'function'
}

/** Calls one of the crate's readers on a `.fig` file, in an instance of its own. */
export async function readWithCrate<T>(
  file: Uint8Array,
  reader: Reader,
  schema: v.GenericSchema<unknown, T>
): Promise<T> {
  const instance = await WebAssembly.instantiate(await module(), {})
  const crate = instance.exports
  if (!isExports(crate, reader)) throw new Error(`scene-graph.wasm does not export ${reader}`)
  const pointer = crate.alloc(file.length)
  new Uint8Array(crate.memory.buffer, pointer, file.length).set(file)
  const length = crate[reader](pointer, file.length)
  const text = new TextDecoder().decode(
    new Uint8Array(crate.memory.buffer, crate.result(), length < 0 ? crate.result_length() : length)
  )
  if (length < 0) throw new Error(text)
  const parsed = v.safeParse(v.pipe(v.string(), v.parseJson(), schema), text)
  if (!parsed.success) throw new Error(`${reader} wrote an unexpected shape`)
  return parsed.output
}

const brief = (value: unknown) => (JSON.stringify(value) ?? 'nothing').slice(0, 200)

/** A difference between the TypeScript reader and the crate, as the comparisons report one. */
export const difference = (what: string, reader: unknown, crate: unknown) =>
  `${what}: reader ${brief(reader)}, crate ${brief(crate)}`
