import { isEmptyObject, isEqual } from 'es-toolkit'

import type {
  SceneGraph,
  SceneNode,
  Variable,
  VariableCollection,
  VariableCollectionMode
} from '@open-pencil/scene-graph'
import {
  collectionAssetKey,
  derivedAssetVersion,
  styleAssetKey,
  variableAssetKey
} from '@open-pencil/scene-graph/asset-keys'
import { cloneNodeProps } from '@open-pencil/scene-graph/copy'
import { copyImages } from '@open-pencil/scene-graph/images'
import { remapInstanceOverrideState } from '@open-pencil/scene-graph/instances/overrides'
import {
  internalCanvas,
  newSharedStyleId,
  sharedStyleLayers
} from '@open-pencil/scene-graph/shared-styles'
import {
  layerDependencies,
  remappedResourceReferences,
  variableDependencies,
  type ResourceReferences
} from '@open-pencil/scene-graph/transfer'
import { mapVariableValueReferences } from '@open-pencil/scene-graph/variables'

import { applyLayerChanges } from '#core/figma-api/accessors/utils'
import { restyleUsers } from '#core/figma-api/styles/apply'
import { reconcileVariableLayouts } from '#core/layout/variables'

import type { ComponentLibraryRevision } from './types'

/** A revision's variables, collections, modes, and styles, as the document now names them. */
export type LibraryResourceReferences = Omit<ResourceReferences, 'layer' | 'variable'> & {
  /** A library revision carries every variable its layers bind. */
  variable: (id: string) => string
}

function lookup(ids: ReadonlyMap<string, string>): (id: string) => string {
  return (id) => ids.get(id) ?? id
}

/** The document's copy of a library collection: the one holding its key. */
function libraryCollection(graph: SceneGraph, key: string): VariableCollection | undefined {
  return [...graph.variableCollections.values()].find((collection) => collection.key === key)
}

/**
 * Which of the copy's modes each of the library's modes updates, by library mode id. A mode takes
 * the copy's mode that came from it; where there is none, as in a copy made before modes kept
 * that link, it takes an unpaired mode with its name, and otherwise a new one.
 */
function pairModes(
  graph: SceneGraph,
  copy: VariableCollection,
  collection: VariableCollection,
  candidates: readonly VariableCollectionMode[]
): Map<string, string> {
  const unpaired = new Set(candidates.map((mode) => mode.modeId))
  const take = (mode: VariableCollectionMode | undefined) =>
    mode && unpaired.delete(mode.modeId) ? mode.modeId : undefined
  const paired = new Map<string, string>()
  for (const mode of collection.modes) {
    const linked = take(candidates.find((candidate) => candidate.libraryModeId === mode.modeId))
    if (linked) paired.set(mode.modeId, linked)
  }
  for (const mode of collection.modes) {
    if (paired.has(mode.modeId)) continue
    const modeId =
      take(
        candidates.find(
          (candidate) => candidate.name === mode.name && unpaired.has(candidate.modeId)
        )
      ) ?? graph.createMode(copy.id, mode.name)
    if (!modeId) throw new Error(`Cannot add mode ${mode.name} to ${collection.name}`)
    paired.set(mode.modeId, modeId)
  }
  return paired
}

/**
 * The document's copy of `collection`, with a mode for each of its modes. A copy is the
 * library's, so it takes the revision's name and mode names each time, and each of its modes
 * remembers the library mode it came from, so a rename in the library renames it in place and
 * the layers and the document set to it keep following the library.
 */
function importCollection(
  graph: SceneGraph,
  collection: VariableCollection,
  modes: Map<string, string>
): VariableCollection {
  const key = collectionAssetKey(collection)
  const existing = libraryCollection(graph, key)
  if (existing) graph.willChangeCollection(existing.id)
  const copy = existing ?? graph.createCollection(collection.name)
  // A new copy's first mode is the one it was made with, whatever the library names it.
  const candidates = existing
    ? existing.modes
    : copy.modes
        .slice(0, 1)
        .map((mode) => ({ ...mode, name: collection.modes[0]?.name ?? mode.name }))
  const paired = pairModes(graph, copy, collection, candidates)
  for (const [libraryModeId, modeId] of paired) modes.set(libraryModeId, modeId)
  const libraryModes = new Map(collection.modes.map((mode) => [paired.get(mode.modeId), mode]))
  Object.assign(copy, {
    name: collection.name,
    key,
    version: derivedAssetVersion(JSON.stringify(collection)),
    modeAttribute: collection.modeAttribute,
    modes: copy.modes.map((mode) => {
      const source = libraryModes.get(mode.modeId)
      return source ? { ...mode, name: source.name, libraryModeId: source.modeId } : mode
    })
  })
  // Bringing a variable in again brings back the collection the file had deleted.
  delete copy.deleted
  graph.setDefaultMode(copy.id, paired.get(collection.defaultModeId) ?? copy.defaultModeId)
  return copy
}

/** The document's copy of `variable` in `collectionId`, by its key; made when it has none. */
function importVariable(graph: SceneGraph, variable: Variable, collectionId: string): Variable {
  const key = variableAssetKey(variable)
  const existing = [...graph.variables.values()].find(
    (candidate) => candidate.key === key && candidate.collectionId === collectionId
  )
  return existing ?? graph.createVariable(variable.name, variable.type, collectionId)
}

/**
 * The document's style for a library style: the copy the library brought in, `held`, or a new one.
 */
function importStyle(
  graph: SceneGraph,
  revision: ComponentLibraryRevision,
  style: SceneNode
): { copy: SceneNode; held: boolean } {
  const { libraryId, revisionId } = revision.manifest
  const assetKey = styleAssetKey(style)
  const existing = [...graph.getAllNodes()].find(
    (node) =>
      node.sharedStyleType !== null &&
      node.librarySource?.identity.libraryId === libraryId &&
      node.librarySource.identity.assetKey === assetKey
  )
  const contentHash = revision.manifest.assets.find((asset) => asset.key === assetKey)?.contentHash
  const librarySource = {
    identity: { libraryId, assetKey, revisionId },
    sourceNodeId: style.id,
    readOnly: true,
    ...(contentHash === undefined ? {} : { contentHash })
  }
  if (existing) {
    const { source: _source, ...fields } = cloneNodeProps(style, null)
    graph.updateNode(existing.id, { ...fields, locked: true, librarySource })
    return { copy: existing, held: true }
  }
  const taken = !!style.source.id && sharedStyleLayers(graph).has(style.source.id)
  const copy = graph.createNode(style.type, internalCanvas(graph).id, {
    ...cloneNodeProps(style, null),
    // Styles from Figma share IDs across files; a taken one gets the document a new one.
    source: { ...style.source, id: taken ? newSharedStyleId() : style.source.id },
    locked: true,
    librarySource
  })
  return { copy, held: false }
}

/**
 * What `layers` of `source` use, and the styles and variables `seeds` names with what they use in
 * turn: a seeded style brings what it binds and paints with, as a layer using it would.
 */
function seededDependencies(
  source: SceneGraph,
  layers: Iterable<SceneNode>,
  seeds: { styles?: Iterable<string>; variables?: Iterable<string> }
) {
  const sourceStyles = seeds.styles ? sharedStyleLayers(source) : null
  const seededStyles = [...(seeds.styles ?? [])].flatMap((id) => sourceStyles?.get(id) ?? [])
  const dependencies = layerDependencies(source, [...layers, ...seededStyles])
  for (const style of seededStyles)
    if (!dependencies.styles.includes(style)) dependencies.styles.push(style)
  const seededVariables = variableDependencies(source, seeds.variables ?? [])
  for (const id of seededVariables.variables) dependencies.variables.add(id)
  for (const id of seededVariables.collections) dependencies.collections.add(id)
  return dependencies
}

/**
 * Brings the styles, variables, collections, and images that `layers` of `revision` use into
 * `graph` as the library's, and returns how the revision's references name them there. A collection the
 * document already has from the library, by key, is reused and takes the revision's values, as
 * does a style. A style's copy is read-only; a variable's stays editable until the next import,
 * an update or placing another component that uses it, puts the library's values back.
 */
export function importLibraryResources(
  graph: SceneGraph,
  revision: ComponentLibraryRevision,
  layers: Iterable<SceneNode>,
  /** Styles and variables of the revision to bring in themselves, by style and variable ID. */
  seeds: { styles?: Iterable<string>; variables?: Iterable<string> } = {}
): LibraryResourceReferences & { styleLayers: string[]; variables: string[] } {
  const source = revision.graph
  const dependencies = seededDependencies(source, layers, seeds)
  const collections = new Map<string, string>()
  const modes = new Map<string, string>()
  const variables = new Map<string, string>()
  const styles = new Map<string, string>()
  for (const id of dependencies.collections) {
    const collection = source.variableCollections.get(id)
    if (collection) collections.set(id, importCollection(graph, collection, modes).id)
  }
  const imported: Array<[Variable, Variable]> = []
  for (const id of dependencies.variables) {
    const variable = source.variables.get(id)
    const collectionId = variable ? collections.get(variable.collectionId) : undefined
    if (!variable || !collectionId) continue
    const copy = importVariable(graph, variable, collectionId)
    variables.set(id, copy.id)
    imported.push([variable, copy])
  }
  const references = {
    variable: lookup(variables),
    collection: lookup(collections),
    mode: lookup(modes),
    style: lookup(styles)
  }
  // Values name other variables and modes, so they are written once every copy exists.
  for (const [variable, copy] of imported) {
    const collection = graph.variableCollections.get(copy.collectionId)
    graph.willChangeVariable(copy.id)
    Object.assign(copy, {
      ...structuredClone(variable),
      id: copy.id,
      collectionId: copy.collectionId,
      key: variableAssetKey(variable),
      version: derivedAssetVersion(JSON.stringify(variable)),
      valuesByMode: Object.fromEntries(
        Object.entries(variable.valuesByMode).map(([modeId, value]) => [
          references.mode(modeId),
          mapVariableValueReferences(value, references.variable, references.mode)
        ])
      ),
      expressions:
        variable.expressions &&
        Object.fromEntries(
          Object.entries(variable.expressions).map(([modeId, expression]) => [
            references.mode(modeId),
            expression
          ])
        )
    })
    // The library's record has no `deleted`, so a copy the file had deleted is restored here.
    delete copy.deleted
    if (collection && !collection.variableIds.includes(copy.id))
      collection.variableIds.push(copy.id)
  }
  copyImages(source.images, graph.images, dependencies.images)
  const styleLayers: string[] = []
  const updatedStyles: string[] = []
  for (const style of dependencies.styles) {
    const { copy, held } = importStyle(graph, revision, style)
    styleLayers.push(copy.id)
    if (held) updatedStyles.push(copy.id)
    if (style.source.id && copy.source.id) styles.set(style.source.id, copy.source.id)
  }
  // A style binds variables and names other styles by the revision's IDs until it is remapped.
  remapLibraryResources(graph, styleLayers, references)
  // Layers hold a style's values themselves, so those of a style the file held take its new ones,
  // and the document's variables it binds, as editing it would give them.
  for (const id of updatedStyles) {
    const style = graph.getNode(id)
    if (!style) continue
    restyleUsers(graph, style, (node, changes, inInstance) =>
      applyLayerChanges(graph, node.id, changes, {}, !inInstance)
    )
  }
  return { ...references, styleLayers, variables: [...variables.values()] }
}

/** Points `ids` at the document's copies of the revision's variables, modes, and styles. */
export function remapLibraryResources(
  graph: SceneGraph,
  ids: Iterable<string>,
  references: LibraryResourceReferences
): void {
  for (const id of ids) {
    const node = graph.getNode(id)
    if (!node) continue
    const changes = remappedResourceReferences(node, references)
    const instanceOverrides = remapInstanceOverrideState(node.instanceOverrides, {
      node: (layer) => layer,
      variable: references.variable,
      collection: references.collection,
      style: references.style,
      mode: references.mode
    })
    if (!isEqual(instanceOverrides, node.instanceOverrides))
      changes.instanceOverrides = instanceOverrides
    if (!isEmptyObject(changes)) graph.updateNode(id, changes)
  }
}

/**
 * Brings what `layers` of `revision` use into `graph` and points `ids`, their copies there, at
 * it. Layers bound to a variable whose value the revision changed take the new value, and the
 * layout it changes, as editing the variable would give them.
 */
export function applyLibraryResources(
  graph: SceneGraph,
  ids: Iterable<string>,
  revision: ComponentLibraryRevision,
  layers: Iterable<SceneNode>,
  seeds: { styles?: Iterable<string>; variables?: Iterable<string> } = {}
): void {
  const imported = importLibraryResources(graph, revision, layers, seeds)
  remapLibraryResources(graph, ids, imported)
  reconcileVariableLayouts(graph, { variables: imported.variables })
}

/**
 * The styles and variables of `revision` that `graph` holds copies of, by their IDs in the
 * revision, as a picker brought them in on their own: an update takes them too, not only what
 * the library's components use.
 */
export function heldLibraryResources(
  graph: SceneGraph,
  revision: ComponentLibraryRevision
): { styles: string[]; variables: string[] } {
  const { libraryId } = revision.manifest
  const heldStyles = new Set(
    [...graph.getAllNodes()].flatMap((node) =>
      node.sharedStyleType !== null && node.librarySource?.identity.libraryId === libraryId
        ? [node.librarySource.identity.assetKey]
        : []
    )
  )
  const styles = revision.manifest.assets.flatMap((asset) => {
    if (asset.type !== 'STYLE' || !heldStyles.has(asset.key)) return []
    const id = revision.graph.getNode(asset.sourceId)?.source.id
    return id ? [id] : []
  })
  const heldVariables = new Set(graph.getLiveVariables().flatMap((variable) => variable.key ?? []))
  const variables = revision.graph
    .getLiveVariables()
    .filter((variable) => heldVariables.has(variableAssetKey(variable)))
    .map((variable) => variable.id)
  return { styles, variables }
}

/**
 * Brings styles and variables of `revision` into `graph` on their own, as a picker uses them, with
 * what they in turn use. The document's ID of each: a style's `source.id`, a variable's ID.
 */
export function importLibraryAssets(
  graph: SceneGraph,
  revision: ComponentLibraryRevision,
  assets: { styles?: readonly string[]; variables?: readonly string[] }
): { styles: Map<string, string>; variables: Map<string, string> } {
  const imported = importLibraryResources(graph, revision, [], assets)
  reconcileVariableLayouts(graph, { variables: imported.variables })
  return {
    styles: new Map((assets.styles ?? []).map((id) => [id, imported.style(id)])),
    variables: new Map((assets.variables ?? []).map((id) => [id, imported.variable(id)]))
  }
}
