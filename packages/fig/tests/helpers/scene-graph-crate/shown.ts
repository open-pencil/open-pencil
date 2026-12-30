import { expect } from 'bun:test'

import { materializeFigArchive } from '#fig/document/materialize'
import { union } from 'es-toolkit'

import type { NodeChange, VariableConsumptionEntry } from '@open-pencil/kiwi/fig/codec'
import { SceneGraph, type SceneNode } from '@open-pencil/scene-graph'
import { isRecord } from '@open-pencil/std/records'
import { guid } from '@open-pencil/test-support/fig/guid'

import { layersOf, READ_AS_EDITOR } from './bindings'
import { BlobIndexes } from './blobs'
import { difference } from './crate'
import { PATH_TEXT_BOX, readBoundLayersWithCrate, sameField, type CrateLayers } from './layers'
import { TREE_FIELDS } from './trees'

type Fields = Record<string, unknown>

/** The fields no part of the crate gives a layer yet; one it starts giving must leave this list. */
const NOT_SHOWN: ReadonlySet<string> = new Set(['textPathBox', 'keyframeTracks', 'motionPresets'])

/** A connector's ends name the layers they join, which the crate does not look up yet. */
const JOINED_LAYERS: ReadonlySet<string> = new Set(['connectorStart', 'connectorEnd'])

const OUTLINES: ReadonlySet<string> = new Set(['fillGeometry', 'strokeGeometry'])

const TEMPLATE_LAYOUT = [
  'layoutMode',
  'primaryAxisAlign',
  'counterAxisAlign',
  'paddingTop',
  'paddingRight',
  'paddingBottom',
  'paddingLeft'
]

/** What a generated frame takes from its type's template, which the crate does not have yet. */
const FROM_TEMPLATE: Partial<Record<SceneNode['type'], ReadonlySet<string>>> = {
  STICKY: new Set([...TEMPLATE_LAYOUT, 'primaryAxisSizing', 'itemSpacing', 'minHeight', 'fills']),
  SHAPE_WITH_TEXT: new Set([
    ...TEMPLATE_LAYOUT,
    'shapeUserHeight',
    'cornerRadius',
    'fills',
    'strokes',
    'strokeWeight',
    'strokeAlign',
    'strokeCap'
  ]),
  CONNECTOR: new Set(['connectorLineType'])
}

/** Lists the reader leaves unset where a layer's own are dropped. */
const NONE_IS_EMPTY: ReadonlySet<string> = new Set(['derivedTextGlyphs'])

/** What a scaled outline's bytes read as, since no blob of the file holds them. */
const SCALED_OUTLINE = 'not a blob of the file'

/**
 * The crate's outlines with the bytes of each one the reader scaled taken as the reader's, since
 * the crate does not scale outlines yet; their number and winding rules still count.
 */
function withoutScaledBytes(reader: unknown, crate: unknown): unknown {
  if (!Array.isArray(reader) || !Array.isArray(crate)) return crate
  return crate.map((outline: unknown, at) => {
    const mine: unknown = reader[at]
    const scaled = isRecord(mine) && mine.commandsBlob === SCALED_OUTLINE
    return scaled && isRecord(outline) ? { ...outline, commandsBlob: SCALED_OUTLINE } : outline
  })
}

const defaults = new Map<SceneNode['type'], SceneNode>()

/** A layer of a type as the scene graph makes one with nothing set. */
function defaultLayer(type: SceneNode['type']): SceneNode {
  let layer = defaults.get(type)
  if (!layer) {
    const graph = new SceneGraph()
    layer = graph.createNode(type, graph.getPages()[0].id)
    defaults.set(type, layer)
  }
  return layer
}

/** Each page's layers as a `.fig` file opens, once every variable and style is resolved. */
export function readerShown(file: Uint8Array) {
  const { graph } = materializeFigArchive(new Uint8Array(file).buffer, READ_AS_EDITOR)
  const pages = graph.getPages().map((page) => ({ id: page.id, layers: layersOf(graph, page) }))
  return { pages, blobs: new BlobIndexes(file) }
}

function layerDifferences(node: SceneNode, crate: Fields, blobs: BlobIndexes): string[] {
  const plain = (value: unknown): unknown =>
    JSON.parse(
      JSON.stringify(value ?? null, (_, inner: unknown) =>
        inner instanceof Uint8Array ? blobs.of(inner) : inner
      )
    )
  const { type, ...reader } = node
  const { nodeType, ...built } = blobs.numbered(crate) as Fields
  const differences = type === nodeType ? [] : [difference(`${node.id} type`, type, nodeType)]
  const fallback = defaultLayer(type)
  for (const field of union(Object.keys(reader), Object.keys(built))) {
    if (TREE_FIELDS.has(field)) continue
    if (NOT_SHOWN.has(field)) {
      if (field in built) differences.push(`${field} is shown but listed as missing`)
      continue
    }
    if (node.textPathData && PATH_TEXT_BOX.has(field)) continue
    if (JOINED_LAYERS.has(field) || FROM_TEMPLATE[type]?.has(field)) continue
    // Only a field left out has its default: null can mean something else, such as a gap that
    // follows another.
    const [mine, shown] = [reader, built].map((layer: Fields) => {
      const value = layer[field] === undefined ? Reflect.get(fallback, field) : layer[field]
      return plain(NONE_IS_EMPTY.has(field) ? (value ?? []) : value)
    })
    const theirs = OUTLINES.has(field) ? withoutScaledBytes(mine, shown) : shown
    if (sameField(field, mine, theirs)) continue
    differences.push(difference(`${node.id} ${node.name} ${field}`, mine, theirs))
  }
  return differences
}

/**
 * Where the layers the crate shows differ from the ones the reader opens, every field but those
 * `trees.ts` compares, and how many layers were compared.
 */
export function shownDifferences(
  { pages, blobs }: ReturnType<typeof readerShown>,
  crate: CrateLayers
): { compared: number; differences: string[] } {
  const differences: string[] = []
  let compared = 0
  for (const { id, layers } of pages) {
    const built = crate.pages.find((page) => page.id === id)?.layers ?? []
    if (layers.length !== built.length) {
      differences.push(difference(`page ${id} layers`, layers.length, built.length))
      continue
    }
    for (const [at, node] of layers.entries()) {
      const theirs = built[at]
      if (!theirs) {
        differences.push(`${node.id}: the crate makes no layer`)
        continue
      }
      compared++
      for (const found of layerDifferences(node, theirs, blobs)) differences.push(found)
    }
  }
  return { compared, differences }
}

/** Compares the layers both show, and gives the reader's, all of them and by name. */
export async function expectSameShown(
  file: Uint8Array
): Promise<{ shown: SceneNode[]; named: (name: string) => SceneNode }> {
  const reader = readerShown(file)
  const { compared, differences } = shownDifferences(reader, await readBoundLayersWithCrate(file))
  expect(differences.slice(0, 20)).toEqual([])
  expect(compared).toBeGreaterThan(0)
  const shown = reader.pages.flatMap((page) => page.layers)
  const named = (name: string) => {
    const layer = shown.find((candidate) => candidate.name === name)
    if (!layer) throw new Error(`The reader opened no layer named ${name}`)
    return layer
  }
  return { shown, named }
}

/** What binds fields to number variables, by the field Figma names. */
export const boundTo = (fields: Record<string, number>): NodeChange['variableConsumptionMap'] => ({
  entries: Object.entries(fields).map(([variableField, variable]) => ({
    variableField: variableField as VariableConsumptionEntry['variableField'],
    variableData: {
      dataType: 'ALIAS',
      resolvedDataType: 'FLOAT',
      value: { alias: { guid: guid(variable) } }
    }
  }))
})
