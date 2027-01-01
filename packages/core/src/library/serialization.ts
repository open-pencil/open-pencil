import { mapValues } from 'es-toolkit'
import { fromUint8Array, isValid, toUint8Array } from 'js-base64'

import { SceneGraph } from '@open-pencil/scene-graph'
import type { SceneNode } from '@open-pencil/scene-graph'
import { migrateInstanceLayers } from '@open-pencil/scene-graph/instances'
import { SCREEN_DEFAULTS } from '@open-pencil/scene-graph/interactions'
import { isRecord } from '@open-pencil/std/records'

import type { PortableSceneGraphData } from '#core/kiwi/fig/parse/portable-data'

import type { ComponentLibraryManifest, ComponentLibraryRevision } from './types'

export type SerializedLibraryGraph = PortableSceneGraphData

export interface SerializedComponentLibraryRevision {
  manifest: ComponentLibraryManifest
  graph: SerializedLibraryGraph
}

export function serializeLibraryRevision(
  revision: ComponentLibraryRevision
): SerializedComponentLibraryRevision {
  return {
    manifest: structuredClone(revision.manifest),
    graph: {
      rootId: revision.graph.rootId,
      nodes: [...revision.graph.nodes].map(([id, node]) => [id, structuredClone(node)]),
      images: [...revision.graph.images].map(([hash, bytes]) => [hash, new Uint8Array(bytes)]),
      variables: [...revision.graph.variables].map(([id, variable]) => [
        id,
        structuredClone(variable)
      ]),
      variableCollections: [...revision.graph.variableCollections].map(([id, collection]) => [
        id,
        structuredClone(collection)
      ]),
      documentColorSpace: revision.graph.documentColorSpace
    }
  }
}

const MAP_TAG = 'openpencil/map'
const OBJECT_TAG = 'openpencil/object'

/**
 * A value of a revision as JSON keeps it: its `Map`s (instance overrides) and byte arrays
 * (images, geometry) tagged, since JSON keeps neither; `decodeStoredLibraryValue` reverses it.
 */
export function encodeStoredLibraryValue(value: unknown): unknown {
  if (value instanceof Map) {
    return {
      $openPencilType: MAP_TAG,
      entries: [...value].map(([key, entry]) => [
        encodeStoredLibraryValue(key),
        encodeStoredLibraryValue(entry)
      ])
    }
  }
  if (value instanceof Uint8Array) return { $bytes: fromUint8Array(value) }
  if (Array.isArray(value)) return value.map(encodeStoredLibraryValue)
  if (value && typeof value === 'object') {
    const encoded = mapValues(value, encodeStoredLibraryValue)
    // An object that already looks like a tag is wrapped, so decoding cannot mistake it for one.
    return '$openPencilType' in value || '$bytes' in value
      ? { $openPencilType: OBJECT_TAG, value: encoded }
      : encoded
  }
  return value
}

/**
 * A revision as a catalog writes it to JSON: the serialized revision with its `Map`s (instance
 * overrides) and byte arrays (images, geometry) tagged, since JSON keeps neither.
 */
export function encodeStoredLibraryRevision(revision: ComponentLibraryRevision): unknown {
  return encodeStoredLibraryValue(serializeLibraryRevision(revision))
}

/** Reverses `encodeStoredLibraryRevision` on parsed JSON; the result still needs validating. */
export function decodeStoredLibraryValue(value: unknown): unknown {
  if (Array.isArray(value)) return value.map(decodeStoredLibraryValue)
  if (!value || typeof value !== 'object') return value
  if ('$openPencilType' in value) {
    if (value.$openPencilType === OBJECT_TAG && 'value' in value && isRecord(value.value)) {
      return mapValues(value.value, decodeStoredLibraryValue)
    }
    if (value.$openPencilType === MAP_TAG && 'entries' in value && Array.isArray(value.entries)) {
      return new Map(
        value.entries.flatMap((entry) =>
          Array.isArray(entry) && entry.length === 2
            ? [[decodeStoredLibraryValue(entry[0]), decodeStoredLibraryValue(entry[1])] as const]
            : []
        )
      )
    }
  }
  if ('$bytes' in value && typeof value.$bytes === 'string' && isValid(value.$bytes)) {
    return toUint8Array(value.$bytes)
  }
  return mapValues(value, decodeStoredLibraryValue)
}

function cloneLibraryNode(node: SceneNode): SceneNode {
  // A revision from before layers had these leaves them out.
  const added: Partial<SceneNode> = {
    guides: [],
    interactions: [],
    ...SCREEN_DEFAULTS
  }
  return { ...added, ...structuredClone(node) }
}

/**
 * A stored revision as it was published, whose assets hash as its manifest says. One from before
 * copies were named by their paths still holds them under ids of their own, so only a check of
 * the revision reads this; `deserializeLibraryRevision` gives it to everything else.
 */
export function deserializePublishedRevision(
  revision: SerializedComponentLibraryRevision
): ComponentLibraryRevision {
  const graph = new SceneGraph()
  graph.rootId = revision.graph.rootId
  graph.nodes = new Map(revision.graph.nodes.map(([id, node]) => [id, cloneLibraryNode(node)]))
  graph.images = new Map(
    revision.graph.images.map(([hash, bytes]) => [hash, new Uint8Array(bytes)])
  )
  graph.variables = new Map(revision.graph.variables)
  graph.variableCollections = new Map(revision.graph.variableCollections)
  graph.documentColorSpace = revision.graph.documentColorSpace
  for (const node of graph.getAllNodes())
    if (node.type === 'CONNECTOR') graph.connectorIds.add(node.id)
  graph.reindexInstances()
  return { manifest: structuredClone(revision.manifest), graph }
}

/** A stored revision in the current model, with copies named by their paths. */
export function deserializeLibraryRevision(
  revision: SerializedComponentLibraryRevision
): ComponentLibraryRevision {
  const published = deserializePublishedRevision(revision)
  migrateInstanceLayers(published.graph)
  return published
}
