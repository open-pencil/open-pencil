import { spyOn } from 'bun:test'

import { LENIENT } from '#fig-tests/helpers/fig-crate'
import * as layoutModule from '#fig/document/bindings/layout'
import { materializeFigArchive } from '#fig/document/materialize'
import type { materializeVariableResources } from '#fig/document/variables'
import { isEqual, mapValues, sortBy } from 'es-toolkit'
import * as v from 'valibot'

import type { NodeChange } from '@open-pencil/kiwi/fig/codec'
import { guidToString } from '@open-pencil/kiwi/fig/guid'
import { SceneGraph, type SceneNode, type VariableValue } from '@open-pencil/scene-graph'
import { isGeneratedFrame } from '@open-pencil/scene-graph/generated'
import {
  resolveVariable,
  resolveVariableInModes,
  VariableResolutionError
} from '@open-pencil/scene-graph/variables'
import { appendAll } from '@open-pencil/std/arrays'
import { repoPath } from '@open-pencil/test-support/paths'

/** The raw exports `packages/scene-graph/crate/src/wasm.rs` gives a host. */
interface VariablesCrateExports {
  memory: WebAssembly.Memory
  alloc(length: number): number
  read_variables(pointer: number, length: number): number
  read_bindings(pointer: number, length: number): number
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

/** Calls one of the crate's readers on a `.fig` file, in an instance of its own. */
async function readWithCrate<T>(
  file: Uint8Array,
  reader: 'read_variables' | 'read_bindings',
  schema: v.GenericSchema<unknown, T>
): Promise<T> {
  const instance = await WebAssembly.instantiate(await module(), {})
  const crate = instance.exports
  if (!isExports(crate)) throw new Error('scene-graph.wasm does not export the variables reader')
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

/** Reads a `.fig` file's variables with the scene graph crate. */
export function readVariablesWithCrate(file: Uint8Array): Promise<CrateVariables> {
  return readWithCrate(file, 'read_variables', crateVariablesSchema)
}

/** Each page's layers in depth-first order, with the values their bindings give them by key. */
export const crateBindingsSchema = v.object({
  pages: v.array(
    v.object({
      id: v.string(),
      layers: v.array(
        v.object({ name: v.nullable(v.string()), values: v.record(v.string(), v.unknown()) })
      )
    })
  )
})
export type CrateBindings = v.InferOutput<typeof crateBindingsSchema>

/** What each layer of a `.fig` file takes from its variables, as the scene graph crate reads it. */
export function readBindingsWithCrate(file: Uint8Array): Promise<CrateBindings> {
  return readWithCrate(file, 'read_bindings', crateBindingsSchema)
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

/**
 * A bound field's value as the scene graph holds it: a paint's color and opacity for a paint,
 * and the one property for an effect's.
 */
function boundValue(node: SceneNode, key: string): unknown {
  const effect = /^effects\/(\d+)\/(color|radius|spread|offsetX|offsetY)$/.exec(key)
  if (effect) {
    const bound = node.effects.at(Number(effect[1]))
    if (!bound) return undefined
    if (effect[2] === 'offsetX') return bound.offset.x
    if (effect[2] === 'offsetY') return bound.offset.y
    return Reflect.get(bound, effect[2])
  }
  const paint = /^(fills|strokes)\/(\d+)\/color$/.exec(key)
  if (paint) {
    const list = paint[1] === 'fills' ? node.fills : node.strokes
    const bound = list.at(Number(paint[2]))
    return bound && { color: bound.color, opacity: bound.opacity }
  }
  return Reflect.get(node, key)
}

/** The numeric text fields a text style can bind, which a styled text follows. */
const TEXT_STYLE_NUMBERS = ['fontSize', 'fontWeight', 'lineHeight', 'letterSpacing']

/** The fields a layer's bindings, or its text style's, can set, with their values. */
const boundValues = (node: SceneNode) =>
  Object.fromEntries(
    [
      ...Object.keys(node.boundVariables),
      ...(node.type === 'TEXT' && node.textStyleId ? TEXT_STYLE_NUMBERS : [])
    ].map((key) => [key, structuredClone(boundValue(node, key))])
  )

/**
 * A page's layers in depth-first order, the page first, as the crate lists its occurrences. A
 * generated frame's layers, such as a sticky's text, are built from its template rather than
 * read from records, so the crate has none for them.
 */
function layersOf(graph: SceneGraph, page: SceneNode): SceneNode[] {
  const layers = [page]
  if (isGeneratedFrame(page)) return layers
  for (const id of page.childIds) {
    const child = graph.getNode(id)
    if (child) appendAll(layers, layersOf(graph, child))
  }
  return layers
}

const ignore = () => undefined

/**
 * How an editor load reads a file, reporting what it cannot read rather than refusing the file,
 * and applying the bounds Figma saved for instance layers, as the crate does.
 */
const READ_AS_EDITOR = {
  ...LENIENT,
  onUnsupportedResource: ignore,
  onUnsupportedVariableExpression: ignore,
  onUnsupportedVariableType: ignore,
  onUnresolvedBinding: ignore
}

/**
 * Each page's layers as the reader materializes them, with their bound fields' values before
 * the document binding passes run and after.
 */
export function readerBindings(file: Uint8Array) {
  const before = new Map<string, Record<string, unknown>>()
  const layout = layoutModule.applyDocumentLayoutBindings
  const spy = spyOn(layoutModule, 'applyDocumentLayoutBindings').mockImplementation(
    (graph, savedSizes, materialized, layoutScales) => {
      for (const node of materialized) before.set(node.id, boundValues(node))
      return layout(graph, savedSizes, materialized, layoutScales)
    }
  )
  let graph: SceneGraph
  try {
    ;({ graph } = materializeFigArchive(new Uint8Array(file).buffer, READ_AS_EDITOR))
  } finally {
    spy.mockRestore()
  }
  return graph.getPages().map((page) => ({
    id: page.id,
    layers: layersOf(graph, page).map((node) => ({
      name: node.name,
      before: before.get(node.id) ?? {},
      after: boundValues(node)
    }))
  }))
}

/**
 * Where the crate's bound values differ from the layers the reader materialized, and how many
 * bound values were compared. Pages pair by their GUID: the reader leaves out Figma's internal page.
 */
export function bindingDifferences(
  reader: ReturnType<typeof readerBindings>,
  crate: CrateBindings
): { compared: number; differences: string[] } {
  const differences: string[] = []
  let compared = 0
  for (const [at, { id, layers }] of reader.entries()) {
    const crateLayers = crate.pages.find((page) => page.id === id)?.layers ?? []
    const aligned = layers.length === crateLayers.length
    for (const [index, layer] of layers.entries()) {
      const theirs = crateLayers[index]
      // A record without a name takes a default one in the reader and none in the crate.
      if (!aligned || (theirs?.name != null && theirs.name !== layer.name)) {
        differences.push(
          `page ${at} layer ${index}: reader ${layer.name} (${layers.length} layers), ` +
            `crate ${theirs?.name} (${crateLayers.length} layers)`
        )
        break
      }
      compared += Object.keys(layer.after).length
      for (const [key, value] of Object.entries(theirs.values))
        if (!isEqual(layer.after[key], value))
          differences.push(
            `${layer.name} ${key}: reader ${JSON.stringify(layer.after[key])}, crate ${JSON.stringify(value)}`
          )
      for (const key of Object.keys(layer.after))
        if (!isEqual(layer.before[key], layer.after[key]) && !(key in theirs.values))
          differences.push(`${layer.name} ${key}: the reader changes it, the crate does not`)
    }
  }
  return { compared, differences }
}
