import { asCrateWrites, LENIENT, withoutCopiedDefaults } from '#fig-tests/helpers/fig-crate'
import { parseFigBuffer } from '#fig/archive/index'
import { createFigDocumentSession } from '#fig/document/session'
import { isBlobIndexField } from '#fig/node-change/blobs'
import { isEqual, keyBy, mapKeys, mapValues, pick, union } from 'es-toolkit'
import * as v from 'valibot'

import { guidToString } from '@open-pencil/kiwi/fig/guid'
import type { SceneGraph, SceneNode } from '@open-pencil/scene-graph'
import {
  instanceLayerId,
  layerOverrideValue,
  parseOverridePathKey
} from '@open-pencil/scene-graph/instances'
import { swappedInMissingComponent } from '@open-pencil/scene-graph/instances/overrides'
import { appendAll } from '@open-pencil/std/arrays'
import { isRecord } from '@open-pencil/std/records'

import { difference, readWithCrate } from './crate'

/** What the crate gives each layer so far: its place in the tree, its component links, what it
 * keeps of its record, and the fields it overrides, compared beside them. */
const FIELDS = [
  'id',
  'parentId',
  'childIds',
  'componentId',
  'componentPropertyDefinitions',
  'componentPropertyReferences',
  'componentPropertyAssignments',
  'componentPropertyValues'
] as const satisfies ReadonlyArray<keyof SceneNode>

const fieldsSchema = v.record(v.string(), v.unknown())
const sourceSchema = v.looseObject({
  fig: v.looseObject({
    layout: v.nullable(fieldsSchema),
    rawNodeFields: fieldsSchema
  })
})
const treeSchema = v.array(
  v.looseObject({
    id: v.string(),
    overrides: v.record(v.string(), v.array(v.string())),
    source: sourceSchema
  })
)
const crateTreesSchema = v.object({
  pages: v.array(v.object({ id: v.string(), layers: treeSchema })),
  all: treeSchema
})
type Trees = v.InferOutput<typeof crateTreesSchema>
export type Tree = Trees['all']

/** The layers a `.fig` file opens as, each page alone and all in turn, as the crate builds them. */
export async function readTreesWithCrate(file: Uint8Array): Promise<Trees> {
  const trees = await readWithCrate(file, 'read_trees', crateTreesSchema)
  const blobs = new BlobIndexes(file)
  const numbered = (tree: Tree) =>
    tree.map((layer) => ({ ...layer, source: crateSource(layer.source, blobs) }))
  return {
    pages: trees.pages.map(({ id, layers }) => ({ id, layers: numbered(layers) })),
    all: numbered(trees.all)
  }
}

/**
 * Which fields an instance overrides, by the path of the layer they are on, its own under an empty
 * one, and the missing component a swap names. The crate leaves other values out, since each is
 * what the layer shows, so one that is not is named with its value.
 */
function overrides(graph: SceneGraph, { id, instanceOverrides }: SceneNode) {
  const names = (path: string, fields: ReadonlyMap<string, unknown>) => {
    const layer = graph.getNode(path ? instanceLayerId(id, parseOverridePathKey(path)) : id)
    return [...fields].map(([field, value]) => {
      const missing = swappedInMissingComponent(value)
      if (missing) return `${field} ${guidToString(missing)}`
      const shown = layer && layerOverrideValue(layer, field)
      return isEqual(value, shown) ? field : `${field} is ${JSON.stringify(value)}`
    })
  }
  const layers = [['', instanceOverrides.self] as const, ...instanceOverrides.layers]
  return Object.fromEntries(
    layers
      .filter(([, fields]) => fields.size > 0)
      .map(([path, fields]) => [path, names(path, fields).sort()])
  )
}

/** A file's blobs, each by its bytes: a layer keeps a blob's bytes where the file has its index. */
class BlobIndexes {
  private readonly indexes = new Map<unknown, number>()

  private readonly blobs: readonly Uint8Array[]

  constructor(file: Uint8Array) {
    this.blobs = parseFigBuffer(new Uint8Array(file).buffer).blobs
    for (const [index, blob] of this.blobs.entries()) {
      const key = Bun.hash(blob)
      if (!this.indexes.has(key)) this.indexes.set(key, index)
    }
  }

  /** The first blob holding these bytes, as files repeat blobs. */
  of(bytes: Uint8Array): number | string {
    return this.indexes.get(Bun.hash(bytes)) ?? 'not a blob of the file'
  }

  first(index: number): number | string {
    return index in this.blobs ? this.of(this.blobs[index]) : index
  }
}

type Source = v.InferOutput<typeof sourceSchema>

/** What the crate says a layer keeps, as `keptSource` gives the reader's: repeats of one blob as one. */
const crateSource = (source: Source, blobs: BlobIndexes): Source => {
  const text = JSON.stringify(source, (key, inner: unknown) =>
    isBlobIndexField(key) && typeof inner === 'number' ? blobs.first(inner) : inner
  )
  return v.parse(sourceSchema, withoutCopiedDefaults(JSON.parse(text) as unknown))
}

/**
 * What a layer keeps of its record, as JSON holds it: a kept blob as its index in the file and
 * other bytes as numbers. No field counts as edited in a file just read.
 */
function keptSource({ source }: SceneNode, blobs: BlobIndexes): Source {
  const { editedFields, ...kept } = source
  return v.parse(
    sourceSchema,
    asCrateWrites({ ...kept, ...(editedFields.length > 0 && { editedFields }) }, (value) => {
      const blob = isRecord(value) ? value.__openPencilFigmaBlob : undefined
      return blob instanceof Uint8Array ? blobs.of(blob) : value
    })
  )
}

/** A graph's layers with the crate's fields, a page's parent left out as the crate leaves it. */
function graphTree(graph: SceneGraph, blobs: BlobIndexes): Tree {
  return [...graph.getAllNodes()]
    .filter((node) => node.id !== graph.rootId)
    .map((node) => ({
      ...pick(node, [...FIELDS]),
      nodeType: node.type,
      overrides: overrides(graph, node),
      source: keptSource(node, blobs),
      parentId: node.parentId === graph.rootId ? null : node.parentId
    }))
}

/** A file opens as in the app, which leaves out what it cannot resolve. */
const AS_OPENED = {
  ...LENIENT,
  onUnresolvedBinding: () => undefined,
  onUnsupportedVariableExpression: () => undefined,
  onUnsupportedVariableType: () => undefined
}

/** The same trees as the reader's session opens them. */
export function readerTrees(file: Uint8Array): Trees {
  const open = () => createFigDocumentSession(new Uint8Array(file).buffer, AS_OPENED)
  const blobs = new BlobIndexes(file)
  const all = open()
  const pages = all.pages.map(({ id }) => {
    all.loadPage(id)
    const alone = open()
    alone.loadPage(id)
    return { id, layers: graphTree(alone.graph, blobs) }
  })
  return { pages, all: graphTree(all.graph, blobs) }
}

/**
 * The parts of a layer's source metadata, its raw record fields each on its own and named
 * apart, since both hold fields such as `componentPropAssignments`. A layer that keeps
 * no layout has none or an empty one by how it was made.
 */
const sourceFields = ({
  fig: { rawNodeFields, layout, ...fig },
  ...source
}: Source): Record<string, unknown> => ({
  ...source,
  ...fig,
  layout: layout ?? {},
  ...mapKeys(rawNodeFields, (_, field) => `rawNodeFields.${field}`)
})

function layerDifferences(where: string, reader: Tree, crate: Tree): string[] {
  const read = keyBy(reader, ({ id }) => id)
  const built = keyBy(crate, ({ id }) => id)
  const differences: string[] = []
  const compare = (what: string, read: unknown, built: unknown) => {
    if (!isEqual(read, built)) differences.push(difference(`${where} ${what}`, read, built))
  }
  if (crate.length !== Object.keys(built).length) differences.push(`${where}: repeated layer ids`)
  for (const id of union(Object.keys(read), Object.keys(built))) {
    if (!(id in read) || !(id in built)) {
      compare(id, read[id], built[id])
      continue
    }
    const { overrides, source, ...layer } = read[id]
    const { overrides: builtOverrides, source: builtSource, ...builtLayer } = built[id]
    for (const field of union(Object.keys(layer), Object.keys(builtLayer)))
      compare(`${id} ${field}`, layer[field], builtLayer[field])
    for (const path of union(Object.keys(overrides), Object.keys(builtOverrides)))
      compare(`${id} overrides "${path}"`, overrides[path], builtOverrides[path])
    // Most layers keep the same, so only those that do not are told apart field by field.
    if (isEqual(source, builtSource)) continue
    const [kept, builtKept] = [sourceFields(source), sourceFields(builtSource)]
    for (const field of union(Object.keys(kept), Object.keys(builtKept)))
      compare(`${id} source ${field}`, kept[field], builtKept[field])
  }
  return differences
}

/** Where the crate's layers differ from the reader's, and how many were compared. */
export function treeDifferences(
  reader: Trees,
  crate: Trees
): { compared: number; differences: string[] } {
  // As JSON holds them: without undefined fields.
  const saved = v.parse(v.pipe(v.string(), v.parseJson(), crateTreesSchema), JSON.stringify(reader))
  const trees = ({ pages, all }: Trees) =>
    mapValues(
      keyBy([...pages, { id: 'every page', layers: all }], ({ id }) => id),
      ({ layers }) => layers
    )
  const read = trees(saved)
  const built = trees(crate)
  const differences: string[] = []
  let compared = 0
  for (const id of union(Object.keys(read), Object.keys(built))) {
    compared += read[id]?.length ?? 0
    appendAll(differences, layerDifferences(id, read[id] ?? [], built[id] ?? []))
  }
  return { compared, differences }
}
