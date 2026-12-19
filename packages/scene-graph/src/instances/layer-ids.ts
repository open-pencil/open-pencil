import type { SceneGraph } from '../graph'
import type { SceneNode } from '../types'

/**
 * Where a layer inside an instance sits: the outermost instance it belongs to, and the ids of
 * the component layers leading to it, through nested instances. Figma addresses instance
 * sublayers the same way, in ids such as `I16:25;16:23;16:19` and override `guidPath`s.
 */
export interface InstanceLayerAddress {
  /** The outermost instance: one placed on a page, in a frame, or directly in a component. */
  readonly owner: string
  /** Definition-level layer ids, outermost first. Never empty. */
  readonly path: readonly string[]
}

const PREFIX = 'I'
const SEPARATOR = ';'

/** The id of the copy at `path` inside `owner`. */
export function instanceLayerId(owner: string, path: readonly string[]): string {
  if (path.length === 0) throw new Error('An instance layer path needs at least one layer')
  return `${PREFIX}${owner}${SEPARATOR}${path.join(SEPARATOR)}`
}

/** The address an instance layer's id spells, or null for a layer that is not a copy. */
export function parseInstanceLayerId(id: string): InstanceLayerAddress | null {
  if (!id.startsWith(PREFIX)) return null
  const [owner, ...path] = id.slice(PREFIX.length).split(SEPARATOR)
  if (!owner || path.length === 0 || path.some((segment) => !segment)) return null
  return { owner, path }
}

/**
 * An id from outside the graph, such as a `.pen` layer's, as a layer of its own takes it. A copy's
 * id joins its path with `;`, so a foreign id holding one could read as a copy or split into two
 * steps of a path; it is escaped as `%3B`, and `%` as `%25`, so distinct ids stay distinct and an
 * id without either stays as it is.
 */
export function ownLayerId(foreign: string): string {
  return foreign.replaceAll('%', '%25').replaceAll(SEPARATOR, '%3B')
}

/** Whether `id` names a copy inside an instance rather than a layer of its own. */
export function isInstanceLayerId(id: string): boolean {
  return parseInstanceLayerId(id) !== null
}

/** The key overrides use for a layer path. */
export function overridePathKey(path: readonly string[]): string {
  return path.join(SEPARATOR)
}

/** The layer path an override key names. */
export function parseOverridePathKey(key: string): string[] {
  return key.split(SEPARATOR)
}

/** Whether `path` is `prefix` or a layer below it, such as one inside the nested instance it names. */
export function pathStartsWith(path: readonly string[], prefix: readonly string[]): boolean {
  return path.length >= prefix.length && prefix.every((segment, index) => path[index] === segment)
}

/**
 * The path segments that address `source`, a layer of a component, from an instance of that
 * component, as Figma addresses it: the instances it sits inside, outermost first, then its own
 * id. A copy names its outermost instance in its id; a layer of an instance's own, such as slot
 * content it holds, names none, and the instance holding it is found in the graph.
 */
export function layerSegments(graph: SceneGraph, source: Pick<SceneNode, 'id'>): string[] {
  const address = parseInstanceLayerId(source.id)
  if (address) {
    const owner = graph.getNode(address.owner)
    return [...(owner ? layerSegments(graph, owner) : [address.owner]), ...address.path]
  }
  // Only an instance inside the same component can hold the layer.
  const parentId = graph.getNode(source.id)?.parentId
  const holder = parentId
    ? graph.closest(parentId, (node) => node.type === 'INSTANCE' || node.type === 'COMPONENT')
    : undefined
  return holder?.type === 'INSTANCE' ? [...layerSegments(graph, holder), source.id] : [source.id]
}

/**
 * Where the copies an instance shows are made: the outermost instance, and the path to this
 * instance inside it (empty when the instance is the outermost one).
 */
export interface InstanceScope {
  readonly owner: string
  readonly prefix: readonly string[]
}

export function instanceScope(instance: Pick<SceneNode, 'id'>): InstanceScope {
  const address = parseInstanceLayerId(instance.id)
  return address
    ? { owner: address.owner, prefix: address.path }
    : { owner: instance.id, prefix: [] }
}

/** The id of the copy of component layer `source` that an instance with `scope` shows. */
export function copyLayerId(
  graph: SceneGraph,
  scope: InstanceScope,
  source: Pick<SceneNode, 'id'>
): string {
  return instanceLayerId(scope.owner, [...scope.prefix, ...layerSegments(graph, source)])
}
