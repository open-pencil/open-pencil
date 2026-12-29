import { writeRecord, type YFields } from '#collab/records'
import { ORDER_KEY_FIELD, PAGE_FIELD, PARENTS_FIELD } from '#collab/shared-tree/fields'
import { cloneDeep, isEqual, isPlainObject, omit } from 'es-toolkit'
import * as v from 'valibot'
import * as Y from 'yjs'

import type {
  DerivedTextGlyph,
  Fill,
  GeometryPath,
  NodeType,
  SceneNode,
  SourceMetadata
} from '@open-pencil/scene-graph'
import {
  createDefaultNode,
  createDefaultSourceMetadata
} from '@open-pencil/scene-graph/node-defaults'
import { fillSchema } from '@open-pencil/scene-graph/paints'
import {
  matrixSchema,
  vectorSchema,
  type Matrix,
  type Vector
} from '@open-pencil/scene-graph/primitives'

import { glyphOutlines, readGlyphs, writeGlyphs } from './glyphs'
import { readDecorationLengths } from './lengths'
import { OVERRIDES_FIELD, readOverrides, writeOverrides } from './overrides'
import { SPEC_SOURCE_FIELD, withoutSpecSource, withSpecSource, writeSpecSource } from './text'

const DERIVED_NODE_FIELDS = new Set<keyof SceneNode>(['textPicture'])
/**
 * The layer tree syncs as parent entries, order keys and pages (`shared-tree/fields.ts`), so a
 * layer's own fields leave out its place in the tree, and decoding skips the tree's fields.
 */
const TREE_FIELDS = new Set<string>([
  'parentId',
  'childIds',
  PARENTS_FIELD,
  ORDER_KEY_FIELD,
  PAGE_FIELD
])
type YjsNodeLike = {
  entries(): IterableIterator<[string, unknown]>
  /** The room the layer is in, which keeps the glyph outlines its text refers to. */
  readonly doc?: Y.Doc | null
}

/** Fields every layer map keeps, default or not: what the layer is. */
const IDENTITY_FIELDS = new Set<string>(['id', 'type'])

/**
 * How a layer's Figma metadata reaches a room:
 * - full: the room carries it, as a peer-to-peer room does for peers with no file of their own.
 * - file: every peer opened the stored file, which holds it, so the room leaves it out.
 * - shared: a peer added the layer to a stored document's room, which the other peers' files
 *   lack, so the room carries it in full.
 */
export type NodeMetadataMode = 'full' | 'file' | 'shared'

const SHARED_METADATA_KEY = 'sharedFileMetadata'

/** Whether the room carries all of this layer's metadata because a peer added it later. */
export function sharesAddedLayerMetadata(ynode: Pick<YFields, 'get'>): boolean {
  const source = ynode.get('source')
  return isPlainObject(source) && source[SHARED_METADATA_KEY] === true
}

/** Whether the room left this layer's Figma metadata to the file each peer opened. */
export function leavesFigmaMetadataToFile(ynode: Pick<YFields, 'get'>): boolean {
  const source = ynode.get('source')
  return isPlainObject(source) && source.format === 'fig' && !('fig' in source)
}

/** A layer's fields as a shared document holds them, without the rest of the room. */
function encodeFields(
  node: SceneNode,
  metadata: NodeMetadataMode = 'full'
): Record<string, unknown> {
  const encoded: Record<string, unknown> = {}
  for (const [key, value] of Object.entries(node)) {
    if (DERIVED_NODE_FIELDS.has(key as keyof SceneNode) || TREE_FIELDS.has(key)) continue
    // The overrides are shared entry by entry (`overrides.ts`).
    if (key === OVERRIDES_FIELD) continue
    if (metadata === 'file') {
      if (key === 'derivedTextGlyphs') continue
      if (key === 'source' && node.source.format === 'fig') {
        // eslint-disable-next-line unicorn/prefer-structured-clone -- copies a byte array view's own bytes, not its whole buffer.
        encoded[key] = cloneDeep(omit(node.source, ['fig']))
        continue
      }
    }
    if (metadata === 'shared' && key === 'source') {
      // eslint-disable-next-line unicorn/prefer-structured-clone -- copies a byte array view's own bytes, not its whole buffer.
      encoded[key] = { ...cloneDeep(node.source), [SHARED_METADATA_KEY]: true }
      continue
    }
    // eslint-disable-next-line unicorn/prefer-structured-clone -- copies a byte array view's own bytes, not its whole buffer.
    encoded[key] = cloneDeep(value)
  }
  // A spec block's Markdown is shared as text of its own (`node/text.ts`).
  encoded.pluginData = withoutSpecSource(node)
  return encoded
}

const encodedDefaults = new Map<NodeType, Readonly<Record<string, unknown>>>()

/** A new layer of this type, as a shared document holds it. */
function defaultFields(type: NodeType): Readonly<Record<string, unknown>> {
  let fields = encodedDefaults.get(type)
  if (!fields) {
    fields = encodeFields(createDefaultNode(() => '', type))
    encodedDefaults.set(type, fields)
  }
  return fields
}

/**
 * A layer's fields as a shared document holds them: only those that differ from a new layer of
 * its type, the rest `undefined`, so writing it removes them and peers read the defaults back.
 * A layer holds some 170 fields and an imported one sets a handful, and a room stores each entry
 * with its own key and bookkeeping. The instance overrides are left out: `syncEncodedNodeToYMap`
 * writes them as a map of their own (`overrides.ts`). Text's glyph outlines go to the room's shared outlines
 * when `glyphs` is given (`node/glyphs.ts`).
 */
export function encodeNodeForYjs(
  node: SceneNode,
  glyphs?: Y.Map<Uint8Array>,
  metadata: NodeMetadataMode = 'full'
): Record<string, unknown> {
  const encoded = encodeFields(node, metadata)
  const defaults = defaultFields(node.type)
  for (const key of Object.keys(defaults)) {
    if (!IDENTITY_FIELDS.has(key) && isEqual(encoded[key], defaults[key])) encoded[key] = undefined
  }
  // An earlier version of the room may still hold the outlines of this layer.
  if (metadata === 'file') encoded.derivedTextGlyphs = undefined
  if (glyphs && Array.isArray(encoded.derivedTextGlyphs)) {
    encoded.derivedTextGlyphs = writeGlyphs(glyphs, encoded.derivedTextGlyphs as DerivedTextGlyph[])
  }
  return encoded
}

/**
 * The document node's plugin data is shared entry by entry beside the layers
 * (`document/sync.ts`), so the document node's own map leaves it out.
 */
export const DOCUMENT_NODE_FIELDS: readonly (keyof SceneNode)[] = ['pluginData']

export function syncEncodedNodeToYMap(
  node: SceneNode,
  ynode: YFields & { readonly doc?: Y.Doc | null },
  omitted: readonly (keyof SceneNode)[] = [],
  metadata: NodeMetadataMode = 'full'
): void {
  for (const key of DERIVED_NODE_FIELDS) {
    if (ynode.has(key)) ynode.delete(key)
  }
  // The tree's fields live beside the layer's own, so fields the layer lacks are left alone.
  const glyphs = ynode.doc ? glyphOutlines(ynode.doc) : undefined
  writeRecord(ynode, omit(encodeNodeForYjs(node, glyphs, metadata), omitted), { drop: false })
  if (!omitted.includes('instanceOverrides')) writeOverrides(ynode, node)
  if (!omitted.includes('pluginData')) writeSpecSource(ynode, node)
}

/**
 * A layer's fields as a peer's graph takes them, every one of them: a field the room leaves out
 * holds its type's default, which a layer reset to it reads back. The room's byte arrays, such as
 * a geometry path's commands, are views into the whole update they arrived in, and
 * `structuredClone` copies a view's whole buffer, the update again for every path, so values are
 * copied with `cloneDeep`, which copies a view's own bytes.
 */
export function decodeNodeFromYjs(ynode: YjsNodeLike): Partial<SceneNode> {
  const props: Record<string, unknown> = {}
  let specSource: string | null = null
  let overrides: unknown
  for (const [key, value] of ynode.entries()) {
    if (key === SPEC_SOURCE_FIELD) {
      specSource = value instanceof Y.Text ? value.toJSON() : null
      continue
    }
    if (DERIVED_NODE_FIELDS.has(key as keyof SceneNode) || TREE_FIELDS.has(key)) continue
    if (key === OVERRIDES_FIELD) {
      overrides = value
      continue
    }
    // eslint-disable-next-line unicorn/prefer-structured-clone -- copies a byte array view's own bytes, not its whole buffer.
    props[key] = readDecorationLengths(key, cloneDeep(value))
  }
  // A layer without overrides holds none in the room.
  props.instanceOverrides = readOverrides(overrides)
  const type = props.type
  if (typeof type === 'string') {
    for (const [key, value] of Object.entries(defaultFields(type as NodeType))) {
      // eslint-disable-next-line unicorn/prefer-structured-clone -- copies a byte array view's own bytes, not its whole buffer.
      if (!(key in props) && !IDENTITY_FIELDS.has(key)) props[key] = cloneDeep(value)
    }
  }
  if (Array.isArray(props.derivedTextGlyphs)) {
    props.derivedTextGlyphs = readGlyphs(
      ynode.doc ? glyphOutlines(ynode.doc) : undefined,
      props.derivedTextGlyphs
    )
  }

  props.source = normalizeSourceMetadata(props.source)
  if ('fillGeometry' in props) props.fillGeometry = normalizeGeometryPaths(props.fillGeometry)
  if ('strokeGeometry' in props) props.strokeGeometry = normalizeGeometryPaths(props.strokeGeometry)
  if ('vectorNetwork' in props) props.vectorNetwork = normalizeRegionFills(props.vectorNetwork)
  if (specSource !== null && Array.isArray(props.pluginData)) {
    props.pluginData = withSpecSource({ pluginData: props.pluginData }, specSource)
  }
  props.textPicture = null
  return props
}

export function normalizeSourceMetadata(source: unknown): SourceMetadata {
  const defaults = createDefaultSourceMetadata()
  if (!isPlainObject(source)) return defaults

  const fig = isPlainObject(source.fig) ? source.fig : {}
  return {
    format: source.format === 'fig' ? 'fig' : null,
    id: stringOrNull(source.id),
    orderKey: stringOrNull(source.orderKey),
    editedFields: stringArray(source.editedFields),
    fig: {
      rawSize: normalizeVector(fig.rawSize),
      rawTransform: normalizeMatrix(fig.rawTransform),
      // eslint-disable-next-line unicorn/prefer-structured-clone -- copies a byte array view's own bytes, not its whole buffer.
      rawNodeFields: isPlainObject(fig.rawNodeFields) ? cloneDeep(fig.rawNodeFields) : {},
      layout: isPlainObject(fig.layout)
        ? // eslint-disable-next-line unicorn/prefer-structured-clone -- copies a byte array view's own bytes, not its whole buffer.
          (cloneDeep(fig.layout) as SourceMetadata['fig']['layout'])
        : null,
      symbolOverrides: arrayOrEmpty(fig.symbolOverrides),
      componentPropAssignments: arrayOrEmpty(fig.componentPropAssignments),
      hiddenSlotAssignments: arrayOrEmpty(fig.hiddenSlotAssignments),
      derivedSymbolData: arrayOrEmpty(fig.derivedSymbolData),
      derivedSymbolDataLayoutVersion: numberOrNull(fig.derivedSymbolDataLayoutVersion),
      uniformScaleFactor: numberOrNull(fig.uniformScaleFactor)
    }
  }
}

function normalizeGeometryPaths(value: unknown): GeometryPath[] {
  if (!Array.isArray(value)) return []
  const paths: GeometryPath[] = []
  for (const item of value) {
    if (!isPlainObject(item) || !(item.commandsBlob instanceof Uint8Array)) continue
    paths.push({
      windingRule: item.windingRule === 'EVENODD' ? 'EVENODD' : 'NONZERO',
      commandsBlob: new Uint8Array(item.commandsBlob)
    })
  }
  return paths
}

/**
 * A remote network's region paints, keeping only the ones that are valid fills. Paints that are
 * not a list are none of the region's own, so it draws the layer's rather than nothing.
 */
function normalizeRegionFills(value: unknown): unknown {
  if (!isPlainObject(value) || !Array.isArray(value.regions)) return value
  return {
    ...value,
    regions: value.regions.map((region: unknown) => {
      if (!isPlainObject(region) || !('fills' in region)) return region
      if (!Array.isArray(region.fills)) return omit(region, ['fills'])
      return { ...region, fills: normalizeFills(region.fills) }
    })
  }
}

function normalizeFills(value: unknown): Fill[] {
  return Array.isArray(value) ? value.filter((fill): fill is Fill => v.is(fillSchema, fill)) : []
}

function normalizeVector(value: unknown): Vector | null {
  const result = v.safeParse(vectorSchema, value)
  return result.success ? result.output : null
}

function normalizeMatrix(value: unknown): Matrix | null {
  const result = v.safeParse(matrixSchema, value)
  return result.success ? result.output : null
}

function arrayOrEmpty(value: unknown): unknown[] {
  // eslint-disable-next-line unicorn/prefer-structured-clone -- copies a byte array view's own bytes, not its whole buffer.
  return Array.isArray(value) ? cloneDeep(value) : []
}

function stringArray(value: unknown): string[] {
  return Array.isArray(value)
    ? value.filter((item): item is string => typeof item === 'string')
    : []
}

function stringOrNull(value: unknown): string | null {
  return typeof value === 'string' ? value : null
}

function numberOrNull(value: unknown): number | null {
  return typeof value === 'number' && Number.isFinite(value) ? value : null
}
