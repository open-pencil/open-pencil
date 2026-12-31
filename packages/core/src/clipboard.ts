import {
  embedClipboardImages,
  encodeFigmaClipboard,
  type FigmaClipboardAssetType
} from '@open-pencil/fig/clipboard'
import { symbolOverridesOf } from '@open-pencil/fig/instance-overrides'
import {
  FigBlobTable,
  figmaLineHeight,
  placeKeyframeTracks,
  placeSlotContent,
  relinkConnectorEnds,
  releaseUnwrittenTargets,
  type FigNodeChangeExportRuntime,
  type GridTrackIds,
  sceneNodeToKiwi,
  makeDocumentNodeChange,
  makeCanvasNodeChange
} from '@open-pencil/fig/node-change'
import type { GUID } from '@open-pencil/kiwi/fig'
import { initCodec, type NodeChange as KiwiNodeChange } from '@open-pencil/kiwi/fig/codec'
import { guidToString } from '@open-pencil/kiwi/fig/guid'
import type { SceneGraph, SceneNode } from '@open-pencil/scene-graph'
import {
  collectionAssetKey,
  derivedAssetVersion,
  variableAssetKey
} from '@open-pencil/scene-graph/asset-keys'
import { fractionalPosition } from '@open-pencil/scene-graph/order-keys'
import { ownsSlotContent } from '@open-pencil/scene-graph/slots'
import { appendAll } from '@open-pencil/std/arrays'
import { randomInt } from '@open-pencil/std/random'

import {
  assignComponentPropertyGuids,
  collectComponentPropertyIds,
  partitionWholePropertyIds
} from '#core/io/formats/fig/export/property-ids'
import {
  firstUnclaimedLocalId,
  layerSourceGuids,
  renamedBehaviourPluginData
} from '#core/io/formats/fig/export/setup'
import {
  appendVariableNodeChanges,
  assignSharedStyleGuids,
  assignVariableGuids
} from '#core/io/formats/fig/export/variables'
import { shaderDefinitionFinder } from '#core/shaders/figma'

import { prepareClipboardImport } from './clipboard/fig-import'
import { withFigExportRuntime } from './io/formats/fig/export/runtime'
import { buildFontDigestMap } from './kiwi/fig/node-change/font/digests'
import { cloneSceneGraphForFigExport } from './kiwi/fig/parse/transfer'

export async function prefetchFigmaSchema(): Promise<void> {
  await initCodec()
}

export function importClipboardNodes(
  nodeChanges: KiwiNodeChange[],
  graph: SceneGraph,
  targetParentId: string,
  offsetX = 0,
  offsetY = 0,
  blobs: Uint8Array[] = []
): string[] {
  const operation = prepareClipboardImport(
    nodeChanges,
    graph,
    targetParentId,
    blobs,
    offsetX,
    offsetY
  )
  operation.commit()
  return operation.plan.rootIds
}

/**
 * The document as the clipboard writes it. Figma names the variables and collections a paste
 * uses by key, and keeps a binding to one it knows only by key as a remote variable, as it does
 * for its own clipboard; variables made in OpenPencil have no key, so they take one derived from
 * their ID here, for this copy only. Figma keeps the first value it pasted for a key and version,
 * so the version follows their content and an edited variable pastes with its new value.
 */
function clipboardGraph(graph: SceneGraph): SceneGraph {
  const unkeyed =
    [...graph.variables.values()].some((variable) => !variable.key) ||
    [...graph.variableCollections.values()].some((collection) => !collection.key)
  if (!unkeyed) return graph
  const copy = cloneSceneGraphForFigExport(graph)
  copy.variableCollections = new Map(
    [...graph.variableCollections].map(([id, collection]) => [
      id,
      collection.key
        ? collection
        : {
            ...collection,
            key: collectionAssetKey(collection),
            version: derivedAssetVersion(JSON.stringify(collection))
          }
    ])
  )
  copy.variables = new Map(
    [...graph.variables].map(([id, variable]) => [
      id,
      variable.key
        ? variable
        : {
            ...variable,
            key: variableAssetKey(variable),
            version: derivedAssetVersion(JSON.stringify(variable))
          }
    ])
  )
  return copy
}

export function buildFigmaClipboardHTML(
  nodes: SceneNode[],
  graph: SceneGraph,
  assetType: FigmaClipboardAssetType = 'UNKNOWN'
): Promise<string | null> {
  const written = clipboardGraph(graph)
  return withFigExportRuntime(written, undefined, (runtime) =>
    writeFigmaClipboardHTML(nodes, written, runtime, assetType)
  )
}

/**
 * A layer written twice, on the page and in a set brought as a dependency, keeps its page GUID
 * as the override key of its copy in the set, as Figma keys it (desktop 126), so paths written
 * against the page's GUID still find it.
 */
function keyRenumberedCopies(
  nodeChanges: KiwiNodeChange[],
  nodeIdToGuid: ReadonlyMap<string, GUID>,
  dependencyGuids: ReadonlyMap<string, GUID>
): void {
  const renumbered = new Map<string, GUID>()
  for (const [id, guid] of dependencyGuids) {
    const original = nodeIdToGuid.get(id)
    if (original && (original.sessionID !== guid.sessionID || original.localID !== guid.localID))
      renumbered.set(`${guid.sessionID}:${guid.localID}`, original)
  }
  for (const change of nodeChanges) {
    const original =
      change.guid && renumbered.get(`${change.guid.sessionID}:${change.guid.localID}`)
    if (original && !change.overrideKey) change.overrideKey = original
  }
}

/** A swap kept as its file saved it can name a component the copy lacks, which a paste reports. */
function dropSwapsToUncopiedComponents(nodeChanges: KiwiNodeChange[]): void {
  const copied = new Set(nodeChanges.flatMap(({ guid }) => (guid ? [guidToString(guid)] : [])))
  for (const override of nodeChanges.flatMap(symbolOverridesOf)) {
    if (override.overriddenSymbolID && !copied.has(guidToString(override.overriddenSymbolID))) {
      delete override.overriddenSymbolID
    }
  }
}

async function writeFigmaClipboardHTML(
  nodes: SceneNode[],
  graph: SceneGraph,
  runtime: FigNodeChangeExportRuntime,
  assetType: FigmaClipboardAssetType
): Promise<string | null> {
  const fontDigestMap = await buildFontDigestMap(graph)

  const docGuid = { sessionID: 0, localID: 0 }
  const canvasGuid = { sessionID: 0, localID: 1 }
  // Above every GUID the graph claims, as the document exporter starts, so no record collides.
  const propertyIds = collectComponentPropertyIds(graph)
  const localIdCounter = { value: Math.max(100, firstUnclaimedLocalId(graph, propertyIds)) }

  const nodeChanges: KiwiNodeChange[] = [
    makeDocumentNodeChange(docGuid, graph.documentColorSpace),
    makeCanvasNodeChange(canvasGuid, docGuid, '!', 'Page 1')
  ]

  const exportedTextNodes: SceneNode[] = []
  const collectTextNodes = (node: SceneNode) => {
    if (node.type === 'TEXT') exportedTextNodes.push(node)
    for (const childId of node.childIds) {
      const child = graph.getNode(childId)
      if (child) collectTextNodes(child)
    }
  }

  const nodeIdToGuid = new Map<string, GUID>()
  // One for every layer written, so an instance names the copy its variant's record defines.
  const propertyCopyGuids = new Map<string, GUID>()
  const gridTrackIds: GridTrackIds = new Map()
  const assignedGuidValues = new Set<string>()
  const blobs = new FigBlobTable()
  const variableIds = new Map<string, GUID>()
  const modeIds = new Map<string, GUID>()
  const sourceGuids = layerSourceGuids(graph)
  // One for every layer written, so a component and its instances name a property alike.
  const propertyIdToGuid = new Map<string, GUID>()
  const assignPropertyGuids = (ids: readonly string[]) =>
    assignComponentPropertyGuids(
      ids,
      localIdCounter,
      propertyIdToGuid,
      assignedGuidValues,
      sourceGuids
    )
  const [wholePropertyIds, laterPropertyIds] = partitionWholePropertyIds(propertyIds)
  assignPropertyGuids(wholePropertyIds)
  assignVariableGuids(graph, localIdCounter, variableIds, modeIds, assignedGuidValues, sourceGuids)
  assignPropertyGuids(laterPropertyIds)
  // Behaviours name the properties and variables by the GUIDs just assigned, as a save writes them.
  const pluginDataOverrides = renamedBehaviourPluginData(graph, propertyIdToGuid, variableIds)
  assignSharedStyleGuids(
    [...graph.nodes.values()].filter((node) => node.sharedStyleType !== null),
    localIdCounter,
    nodeIdToGuid,
    assignedGuidValues
  )
  const slotContentRecords: KiwiNodeChange[] = []
  const keyframeRecords: KiwiNodeChange[] = []
  for (let i = 0; i < nodes.length; i++) {
    collectTextNodes(nodes[i])
    appendAll(
      nodeChanges,
      sceneNodeToKiwi(nodes[i], canvasGuid, i, localIdCounter, graph, blobs, {
        nodeIdToGuid,
        fontDigestMap,
        varIdToGuid: variableIds,
        assignedGuidValues,
        modeIdToGuid: modeIds,
        slotContentRecords,
        keyframeRecords,
        wholeInteractionClaims: true,
        propertyCopyGuids,
        gridTrackIds,
        propertyIdToGuid,
        pluginDataOverrides,
        runtime
      })
    )
  }

  const dependencies = new Map<string, SceneNode>()
  const idsWithOwnRecord = (roots: readonly SceneNode[]): Set<string> => {
    const ids = new Set(roots.map((root) => root.id))
    for (const { node } of roots.flatMap((root) => graph.flattenTree(root.id))) {
      const parent = node.parentId ? graph.getNode(node.parentId) : undefined
      const isWrittenBelowParent = !!parent && parent.type !== 'INSTANCE' && ids.has(parent.id)
      if (isWrittenBelowParent || ownsSlotContent(graph, node)) {
        ids.add(node.id)
      }
    }
    return ids
  }
  const selected = idsWithOwnRecord(nodes)
  // An instance of a variant brings the variant's whole set, which defines the properties the
  // variant's copies link to, with every variant beneath it, as Figma copies one (desktop 126).
  const dependencyOf = (component: SceneNode): SceneNode => {
    const parent = component.parentId ? graph.getNode(component.parentId) : undefined
    return component.type === 'COMPONENT' && parent?.type === 'COMPONENT_SET' ? parent : component
  }
  const shaderDefinitions = shaderDefinitionFinder(graph)
  const visitDependencies = (node: SceneNode): void => {
    // Figma runs a shader paint from the shader's definition, which the copy brings beside it.
    for (const definition of shaderDefinitions(node))
      if (!selected.has(definition.id)) dependencies.set(definition.id, definition)
    if (node.type === 'INSTANCE' && node.componentId) {
      const component = graph.getNode(node.componentId)
      if (!component) throw new Error(`Missing clipboard component ${node.componentId}`)
      const dependency = dependencyOf(component)
      if (!selected.has(dependency.id) && !dependencies.has(dependency.id)) {
        dependencies.set(dependency.id, dependency)
        visitDependencies(dependency)
      }
    }
    for (const child of graph.getChildren(node.id)) visitDependencies(child)
  }
  for (const node of nodes) visitDependencies(node)
  for (const node of graph.getAllNodes())
    if (node.sharedStyleType && !selected.has(node.id)) dependencies.set(node.id, node)
  const dependencyCanvas = { sessionID: 0, localID: 2 }
  const hasSlotContent = [...selected].some((id) => {
    const node = graph.getNode(id)
    return !!node && ownsSlotContent(graph, node)
  })
  if (
    dependencies.size ||
    graph.variableCollections.size ||
    hasSlotContent ||
    keyframeRecords.length > 0
  )
    nodeChanges.push({
      ...makeCanvasNodeChange(dependencyCanvas, docGuid, '"', 'Clipboard dependencies'),
      internalOnly: true
    })
  // A set brought for an instance writes every variant beneath it, a copied one too, which
  // takes new GUIDs there as Figma gives it (desktop 126), since the page already has its own.
  const inDependencies = idsWithOwnRecord([...dependencies.values()])
  const dependencyGuids = new Map(
    [...nodeIdToGuid].filter(([id]) => !selected.has(id) || !inDependencies.has(id))
  )
  const isWrittenWithDependency = ({ parentId }: SceneNode) => {
    const holder =
      parentId &&
      graph.closest(parentId, ({ id, type }) => type === 'INSTANCE' || dependencies.has(id))
    return !!holder && holder.type !== 'INSTANCE'
  }
  for (const component of dependencies.values()) {
    if (isWrittenWithDependency(component)) continue
    collectTextNodes(component)
    appendAll(
      nodeChanges,
      sceneNodeToKiwi(component, dependencyCanvas, 0, localIdCounter, graph, blobs, {
        nodeIdToGuid: dependencyGuids,
        fontDigestMap,
        varIdToGuid: variableIds,
        assignedGuidValues,
        modeIdToGuid: modeIds,
        slotContentRecords,
        keyframeRecords,
        wholeInteractionClaims: true,
        propertyCopyGuids,
        gridTrackIds,
        propertyIdToGuid,
        pluginDataOverrides,
        runtime
      })
    )
  }
  keyRenumberedCopies(nodeChanges, nodeIdToGuid, dependencyGuids)
  appendVariableNodeChanges(graph, nodeChanges, dependencyCanvas, variableIds, modeIds)
  // Slot content is collected while instances serialize; it follows the canvas's other records.
  const written = nodeChanges.filter(
    (change) =>
      change.parentIndex?.guid.sessionID === dependencyCanvas.sessionID &&
      change.parentIndex.guid.localID === dependencyCanvas.localID
  ).length
  placeSlotContent(slotContentRecords, dependencyCanvas, written, fractionalPosition)
  appendAll(nodeChanges, slotContentRecords)
  // Tracks are collected as their layers serialize and follow the canvas's other records.
  placeKeyframeTracks(
    keyframeRecords,
    dependencyCanvas,
    written + slotContentRecords.filter((record) => record.isSlotContent === true).length,
    fractionalPosition
  )
  appendAll(nodeChanges, keyframeRecords)
  // A connector copied before a layer its end joins is joined to it now that both have GUIDs.
  relinkConnectorEnds(nodeChanges, graph, nodeIdToGuid)
  // A connector in a dependency joins the copies written beside it there, not the page's.
  relinkConnectorEnds(
    nodeChanges,
    graph,
    new Map([...dependencyGuids].filter(([id]) => inDependencies.has(id)))
  )
  releaseUnwrittenTargets(nodeChanges)
  // Pair each text record with the node it was written from; instance content and slot
  // content are not emitted in traversal order.
  const textById = new Map(exportedTextNodes.map((node) => [node.id, node]))
  const sourceByGuid = new Map<string, SceneNode>()
  for (const [id, guid] of [...nodeIdToGuid, ...dependencyGuids]) {
    const node = textById.get(id)
    if (node) sourceByGuid.set(`${guid.sessionID}:${guid.localID}`, node)
  }
  for (const change of nodeChanges) {
    if (change.type !== 'TEXT' || !change.guid) continue
    const source = sourceByGuid.get(`${change.guid.sessionID}:${change.guid.localID}`)
    if (!source) continue
    change.lineHeight = figmaLineHeight(source.lineHeight)
  }
  dropSwapsToUncopiedComponents(nodeChanges)
  embedClipboardImages(nodeChanges, blobs, graph.images)
  return encodeFigmaClipboard(nodeChanges, blobs.blobs, randomInt(), assetType)
}
