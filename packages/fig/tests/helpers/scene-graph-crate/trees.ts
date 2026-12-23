import { LENIENT } from '#fig-tests/helpers/fig-crate'
import { createFigDocumentSession } from '#fig/document/session'
import { isEqual, keyBy, mapValues, pick, union } from 'es-toolkit'
import * as v from 'valibot'

import type { SceneGraph, SceneNode } from '@open-pencil/scene-graph'
import { appendAll } from '@open-pencil/std/arrays'

import { difference, readWithCrate } from './crate'

/** What the crate gives each layer so far: its place in the tree and its component links. */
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

const treeSchema = v.array(v.looseObject({ id: v.string() }))
const crateTreesSchema = v.object({
  pages: v.array(v.object({ id: v.string(), layers: treeSchema })),
  all: treeSchema
})
type Trees = v.InferOutput<typeof crateTreesSchema>
type Tree = Trees['all']

/** The layers a `.fig` file opens as, each page alone and all in turn, as the crate builds them. */
export function readTreesWithCrate(file: Uint8Array): Promise<Trees> {
  return readWithCrate(file, 'read_trees', crateTreesSchema)
}

/** A graph's layers with the crate's fields, a page's parent left out as the crate leaves it. */
function graphTree(graph: SceneGraph): Tree {
  return [...graph.getAllNodes()]
    .filter((node) => node.id !== graph.rootId)
    .map((node) => ({
      ...pick(node, [...FIELDS]),
      nodeType: node.type,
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
  const all = open()
  const pages = all.pages.map(({ id }) => {
    all.loadPage(id)
    const alone = open()
    alone.loadPage(id)
    return { id, layers: graphTree(alone.graph) }
  })
  return { pages, all: graphTree(all.graph) }
}

function layerDifferences(where: string, reader: Tree, crate: Tree): string[] {
  const read = keyBy(reader, ({ id }) => id)
  const built = keyBy(crate, ({ id }) => id)
  const differences: string[] = []
  if (crate.length !== Object.keys(built).length) differences.push(`${where}: repeated layer ids`)
  for (const id of union(Object.keys(read), Object.keys(built))) {
    if (!(id in read) || !(id in built)) {
      differences.push(difference(`${where} ${id}`, read[id], built[id]))
      continue
    }
    for (const field of union(Object.keys(read[id]), Object.keys(built[id])))
      if (!isEqual(read[id][field], built[id][field]))
        differences.push(difference(`${where} ${id} ${field}`, read[id][field], built[id][field]))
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
