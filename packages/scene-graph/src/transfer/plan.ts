import type { SceneGraph } from '../graph'
import { instanceLayerId, isInstanceLayerId, parseInstanceLayerId } from '../instances/layer-ids'
import { sharedStyleLayers } from '../shared-styles'
import type { ComponentPropertyType, SceneNode, Variable, VariableCollection } from '../types'
import {
  libraryModeOf,
  matchLibraryResources,
  withoutLibraryKey,
  type LibraryReuse
} from './library'
import { prepareNodeTransfer } from './nodes'
import { requireTransferReference } from './references'
import { prepareVariableTransfer, type VariableTransferReferences } from './variables'

export interface GraphTransferInput {
  source: SceneGraph
  rootIds: readonly string[]
  dependencyPageIds: readonly string[]
  target: SceneGraph
  parentId: string
}

/** A transferred style's props under the ID the transfer gives it. */
function withStyleId(
  node: SceneNode,
  props: Partial<SceneNode>,
  styles: ReadonlyMap<string, string>
): Partial<SceneNode> {
  const id =
    node.sharedStyleType !== null && node.source.id ? styles.get(node.source.id) : undefined
  if (!id || id === node.source.id) return props
  return { ...props, source: { ...(props.source ?? node.source), id } }
}

/**
 * The variables and collections a transfer adds, given what the target holds of them: nothing
 * for a copy it holds, and a variable new to a library collection it holds joins that one. A
 * copy that cannot take the place of the target's becomes the target's own, without its key,
 * and a library collection new to the target remembers each library mode, so that a later
 * transfer of it pairs its modes exactly.
 */
function libraryResources(
  prepared: { variables: Variable[]; collections: VariableCollection[] },
  sourceCollections: readonly VariableCollection[],
  references: VariableTransferReferences,
  reuse: LibraryReuse
) {
  const mapped = (id: string) => references.variables.get(id) ?? references.collections.get(id)
  const local = new Set([...reuse.local].map(mapped))
  const reused = {
    collections: [...new Set(reuse.collections.values())],
    variables: [...new Set(reuse.variables.values())],
    styles: [...new Set(reuse.styles.values())]
  }
  const heldCollections = new Set(reused.collections)
  const heldVariables = new Set(reused.variables)
  const own = <T extends { id: string; key?: string; version?: string }>(item: T): T =>
    local.has(item.id) ? withoutLibraryKey(item) : item
  const libraryModes = new Map(
    sourceCollections.flatMap((collection) =>
      collection.key
        ? collection.modes.map((mode) => [references.modes.get(mode.modeId), libraryModeOf(mode)])
        : []
    )
  )
  const collections = prepared.collections
    .filter((collection) => !heldCollections.has(collection.id))
    .map(own)
    .map((collection) =>
      collection.key
        ? {
            ...collection,
            modes: collection.modes.map((mode) => ({
              ...mode,
              libraryModeId: libraryModes.get(mode.modeId)
            }))
          }
        : collection
    )
  const variables = prepared.variables
    .filter((variable) => !heldVariables.has(variable.id))
    .map(own)
  const joined = variables
    .filter((variable) => heldCollections.has(variable.collectionId))
    .map((variable) => ({ collectionId: variable.collectionId, variableId: variable.id }))
  return { variables, collections, joined, reused }
}

/** Preflight a self-contained fragment; allocation does not insert anything into the target. */
export function prepareGraphTransfer(input: GraphTransferInput) {
  const { source, target, parentId } = input
  if (!target.getNode(parentId)) throw new Error(`Missing transfer parent ${parentId}`)
  const reserved = new Set([
    ...target.nodes.keys(),
    ...target.variables.keys(),
    ...target.variableCollections.keys()
  ])
  for (const collection of target.variableCollections.values())
    for (const mode of collection.modes) reserved.add(mode.modeId)
  let sequence = 0
  const namespace = crypto.randomUUID()
  const allocate = (): string => {
    let id = `${namespace}:${sequence++}`
    while (reserved.has(id)) id = `${namespace}:${sequence++}`
    reserved.add(id)
    return id
  }
  const targetStyles = sharedStyleLayers(target)
  const reuse = matchLibraryResources(
    target,
    {
      collections: source.variableCollections.values(),
      variables: source.variables.values(),
      styles: sharedStyleLayers(source).values()
    },
    targetStyles
  )
  const reusedStyle = (node: SceneNode) =>
    node.sharedStyleType !== null && !!node.source.id && reuse.styles.has(node.source.id)
  const ordered: SceneNode[] = []
  const seen = new Set<string>()
  const visit = (id: string): void => {
    if (seen.has(id)) throw new Error(`Repeated transfer node ${id}`)
    const node = source.getNode(id)
    if (!node) throw new Error(`Missing transfer source ${id}`)
    seen.add(id)
    // Layers name the target's copy of a library style it already holds instead.
    if (reusedStyle(node)) return
    ordered.push(node)
    for (const child of node.childIds) visit(child)
  }
  for (const id of [...input.dependencyPageIds, ...input.rootIds]) visit(id)
  const nodes = new Map(
    ordered.flatMap((node) => (isInstanceLayerId(node.id) ? [] : [[node.id, allocate()] as const]))
  )
  // A copy inside an instance is named by its instance and the component layers its path names,
  // so it takes their new ids rather than one of its own.
  const renamed = (id: string) => requireTransferReference(nodes, id, 'node')
  for (const node of ordered) {
    const address = parseInstanceLayerId(node.id)
    if (address)
      nodes.set(node.id, instanceLayerId(renamed(address.owner), address.path.map(renamed)))
  }
  const variables = new Map(
    [...source.variables.keys()].map((id) => [id, reuse.variables.get(id) ?? allocate()])
  )
  const collections = new Map(
    [...source.variableCollections.keys()].map((id) => [
      id,
      reuse.collections.get(id) ?? allocate()
    ])
  )
  const modes = new Map<string, string>()
  for (const collection of source.variableCollections.values()) {
    for (const mode of collection.modes)
      if (!modes.has(mode.modeId))
        modes.set(mode.modeId, reuse.modes.get(mode.modeId) ?? allocate())
  }
  const properties = new Map<string, string>()
  const propertyTypes = new Map<string, ComponentPropertyType>()
  for (const node of ordered)
    for (const definition of node.componentPropertyDefinitions) {
      if (propertyTypes.has(definition.id) && propertyTypes.get(definition.id) !== definition.type)
        throw new Error(`Conflicting property type ${definition.id}`)
      propertyTypes.set(definition.id, definition.type)
      if (!properties.has(definition.id)) properties.set(definition.id, allocate())
    }
  // Layers name a style by the style's own ID, which a transferred style keeps unless the
  // target already holds another style by it: IDs read from Figma are only unique in one file.
  const styles = new Map(reuse.styles)
  for (const node of ordered) {
    const id = node.source.id
    if (node.sharedStyleType === null || !id) continue
    styles.set(id, targetStyles.has(id) ? allocate() : id)
  }
  const references = {
    nodes,
    variables,
    collections,
    modes,
    properties,
    propertyTypes,
    styles
  }
  const resources = libraryResources(
    prepareVariableTransfer(
      [...source.variables.values()],
      [...source.variableCollections.values()],
      references
    ),
    [...source.variableCollections.values()],
    references,
    reuse
  )
  const mapped = (id: string): string => {
    const value = nodes.get(id)
    if (!value) throw new Error(`Missing transfer node mapping ${id}`)
    return value
  }
  const roots = new Set(input.rootIds)
  const dependencies = new Set(input.dependencyPageIds)
  const destinationParent = (node: SceneNode): string => {
    if (roots.has(node.id)) return parentId
    if (dependencies.has(node.id)) return target.rootId
    return mapped(node.parentId ?? '')
  }
  return {
    nodeIds: nodes,
    rootIds: input.rootIds.map(mapped),
    dependencyPageIds: input.dependencyPageIds.map(mapped),
    nodes: ordered.map((node) => ({
      id: mapped(node.id),
      type: node.type,
      parentId: destinationParent(node),
      props: withStyleId(
        node,
        prepareNodeTransfer(node, references, { releaseUncarriedVariables: true }),
        styles
      )
    })),
    ...resources,
    images: new Map([...source.images].map(([hash, bytes]) => [hash, bytes.slice()]))
  }
}
