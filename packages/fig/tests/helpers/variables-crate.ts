import type { materializeVariableResources } from '#fig/document/variables'
import { isEqual, mapValues, sortBy } from 'es-toolkit'
import * as v from 'valibot'

import type { NodeChange } from '@open-pencil/kiwi/fig/codec'
import { guidToString } from '@open-pencil/kiwi/fig/guid'
import { SceneGraph, type VariableValue } from '@open-pencil/scene-graph'
import {
  resolveVariable,
  resolveVariableInModes,
  VariableResolutionError
} from '@open-pencil/scene-graph/variables'
import { repoPath } from '@open-pencil/test-support/paths'

/** The raw exports `packages/scene-graph/crate/src/wasm.rs` gives a host. */
interface VariablesCrateExports {
  memory: WebAssembly.Memory
  alloc(length: number): number
  read_variables(pointer: number, length: number): number
  result(): number
  result_length(): number
}

/** A variable's value in one mode: strictly resolved or the code it fails with, and as drawn. */
const resolutionSchema = v.object({
  strict: v.union([v.object({ value: v.unknown() }), v.object({ error: v.string() })]),
  drawn: v.unknown()
})

/**
 * A file's variables as the scene graph crate reads them: collections, variables, what it left
 * out, and each variable resolved in every mode of its collection, as `read_variables` writes it.
 */
export const crateVariablesSchema = v.object({
  collections: v.array(v.record(v.string(), v.unknown())),
  variables: v.array(v.record(v.string(), v.unknown())),
  diagnostics: v.array(v.record(v.string(), v.unknown())),
  resolved: v.record(v.string(), v.record(v.string(), resolutionSchema))
})
export type CrateVariables = v.InferOutput<typeof crateVariablesSchema>

let compiled: Promise<WebAssembly.Module> | undefined

/** The module `bun run build:wasm` in `packages/scene-graph` builds; `test:shadow` builds it first. */
function module(): Promise<WebAssembly.Module> {
  compiled ??= Bun.file(repoPath('packages/scene-graph/wasm/scene-graph.wasm'))
    .arrayBuffer()
    .then((bytes) => WebAssembly.compile(bytes))
  return compiled
}

function isExports(
  value: WebAssembly.Exports
): value is WebAssembly.Exports & VariablesCrateExports {
  return value.memory instanceof WebAssembly.Memory && typeof value.read_variables === 'function'
}

/** Reads a `.fig` file's variables with the scene graph crate, in an instance of its own. */
export async function readVariablesWithCrate(file: Uint8Array): Promise<CrateVariables> {
  const instance = await WebAssembly.instantiate(await module(), {})
  const crate = instance.exports
  if (!isExports(crate)) throw new Error('scene-graph.wasm does not export the variables reader')
  const pointer = crate.alloc(file.length)
  new Uint8Array(crate.memory.buffer, pointer, file.length).set(file)
  const length = crate.read_variables(pointer, file.length)
  const text = new TextDecoder().decode(
    new Uint8Array(crate.memory.buffer, crate.result(), length < 0 ? crate.result_length() : length)
  )
  if (length < 0) throw new Error(text)
  const parsed = v.safeParse(v.pipe(v.string(), v.parseJson(), crateVariablesSchema), text)
  if (!parsed.success) throw new Error('read_variables wrote an unexpected shape')
  return parsed.output
}

type Materialize = typeof materializeVariableResources

const recordId = (resource: NodeChange) => (resource.guid ? guidToString(resource.guid) : '')

/** A value as the crate writes it: an unsupported expression without the file's tree it keeps. */
function crateShaped(value: VariableValue): VariableValue | Record<string, unknown> {
  if (typeof value === 'object' && 'expression' in value && value.expression === 'UNSUPPORTED') {
    const { value: _kept, ...rest } = value
    return rest
  }
  return value
}

/** The TypeScript reader's reading of `resources`, as `read_variables` writes the crate's. */
export function readerVariables(resources: NodeChange[], materialize: Materialize): CrateVariables {
  const graph = new SceneGraph()
  const diagnostics: Record<string, unknown>[] = []
  materialize(graph, resources, {
    onUnsupported: (resource) =>
      diagnostics.push({ kind: 'unsupported', record: recordId(resource) }),
    onUnsupportedType: (resource) =>
      diagnostics.push({ kind: 'unsupportedType', record: recordId(resource) }),
    onUnsupportedExpression: ({ sourceId, modeId }) =>
      diagnostics.push({ kind: 'unsupportedExpression', record: sourceId, mode: modeId })
  })
  const collections = [...graph.variableCollections.values()]
  const variables = [...graph.variables.values()]
  const resolved: CrateVariables['resolved'] = {}
  for (const variable of variables) {
    const collection = graph.variableCollections.get(variable.collectionId)
    if (!collection) continue
    resolved[variable.id] = {}
    for (const { modeId } of collection.modes) {
      const modeFor = (id: string) =>
        id === collection.id ? modeId : (graph.variableCollections.get(id)?.defaultModeId ?? '')
      let strict: CrateVariables['resolved'][string][string]['strict']
      try {
        strict = { value: resolveVariableInModes(graph, variable.id, modeFor) }
      } catch (error) {
        strict = { error: error instanceof VariableResolutionError ? error.code : 'formula' }
      }
      const drawn = resolveVariable(graph, variable.id, modeId) ?? null
      resolved[variable.id][modeId] = { strict, drawn }
    }
  }
  return {
    collections: collections.map((collection) => ({
      id: collection.id,
      name: collection.name,
      modes: collection.modes.map(({ modeId, name }) => ({ modeId, name: name ?? '' })),
      defaultModeId: collection.defaultModeId,
      ...(collection.deleted && { deleted: true })
    })),
    variables: variables.map((variable) => ({
      id: variable.id,
      name: variable.name,
      type: variable.type,
      collectionId: variable.collectionId,
      valuesByMode: mapValues(variable.valuesByMode, crateShaped),
      ...(variable.deleted && { deleted: true })
    })),
    diagnostics,
    resolved
  }
}

/** Entries by their `id`, in one order, so readers that keep them in hash maps compare. */
const byId = (entries: readonly Record<string, unknown>[]) =>
  sortBy(entries, [(entry) => String(entry.id)])

/** Diagnostics without the reason the crate gives and the TypeScript reporters do not. */
const reported = (diagnostics: readonly Record<string, unknown>[]) =>
  sortBy(
    diagnostics.map(({ reason: _reason, ...diagnostic }) => diagnostic),
    [(diagnostic) => JSON.stringify(diagnostic)]
  )

const brief = (value: unknown) => (JSON.stringify(value) ?? 'nothing').slice(0, 200)

/**
 * Where the crate's reading of a file's variables differs from the TypeScript reader's: each
 * collection, variable, and diagnostic, and every variable resolved in every mode, up to `limit`
 * differences. `values` is how many resolutions were compared.
 */
export function variableDifferences(
  reader: CrateVariables,
  crate: CrateVariables,
  limit: number
): { values: number; differences: string[] } {
  const differences: string[] = []
  const differ = (what: string, expected: unknown, actual: unknown) => {
    if (differences.length < limit && !isEqual(expected, actual))
      differences.push(`${what}: reader ${brief(expected)}, crate ${brief(actual)}`)
  }
  differ('collections', byId(reader.collections), byId(crate.collections))
  differ('variables', byId(reader.variables), byId(crate.variables))
  differ('diagnostics', reported(reader.diagnostics), reported(crate.diagnostics))
  let values = 0
  for (const [id, modes] of Object.entries(reader.resolved))
    for (const [mode, resolution] of Object.entries(modes)) {
      values++
      differ(`${id} in ${mode}`, resolution, crate.resolved[id]?.[mode])
    }
  differ(
    'resolved variables',
    Object.keys(reader.resolved).sort(),
    Object.keys(crate.resolved).sort()
  )
  return { values, differences }
}
