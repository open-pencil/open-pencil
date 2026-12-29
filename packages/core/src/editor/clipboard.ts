import { isEmptyObject, isEqual, omitBy, uniq } from 'es-toolkit'

import { parseFigmaClipboard } from '@open-pencil/fig/clipboard'
import {
  CommittedGraphEventError,
  type ConnectorEndpoint,
  type SceneGraph,
  type SceneNode
} from '@open-pencil/scene-graph'
import { attachedConnectors, endOnCopy } from '@open-pencil/scene-graph/connectors'
import {
  getAxisAlignedBoundsInParent,
  getNodeLocalMatrix
} from '@open-pencil/scene-graph/coordinate'
import {
  copyLayerId,
  instanceLayerId,
  instanceScope,
  isInstanceLayerId,
  keepUsedMainComponents,
  parseInstanceLayerId,
  usedMainComponents
} from '@open-pencil/scene-graph/instances'
import {
  instanceSwapLookup,
  remapInstanceOverrideState
} from '@open-pencil/scene-graph/instances/overrides'
import type { Rect, Vector } from '@open-pencil/scene-graph/primitives'
import { layerImageHashes } from '@open-pencil/scene-graph/transfer'
import { keepPastedBoundPaints, type AppliedBoundPaints } from '@open-pencil/scene-graph/variables'

import { prepareClipboardImport } from '#core/clipboard/fig-import'
import type { FigReaderDiagnostic } from '#core/kiwi/fig/session/options'
import { computeAllLayouts } from '#core/layout'

import { createClipboardAssetActions } from './clipboard/assets'
import { createClipboardCopyActions } from './clipboard/copy'
import type { ClipboardSnapshot } from './clipboard/copy'
import { importClipboardDependenciesWithUndo } from './clipboard/dependencies'
import { createClipboardExportActions } from './clipboard/export'
import { createClipboardFontActions } from './clipboard/fonts'
import {
  assertPlacementDestination,
  capturePlacementDestination,
  showsPlacementDestination,
  type PlacementDestination
} from './clipboard/paste/destination'
import { replaceTargetsWithCreated, selectedReplacementTargets } from './clipboard/paste/replace'
import {
  cycleSafePasteTarget,
  livePastedComponent,
  requestedPasteTarget,
  resolvePasteTarget
} from './clipboard/paste/target'
import { createClipboardPlacementActions, type ClipboardPlacement } from './clipboard/placement'
import { createClipboardSketchActions } from './clipboard/sketch'
import type { ClipboardNodeTree } from './clipboard/snapshot'
import { createClipboardWebActions } from './clipboard/web'
import { acceptsChildren, prepareSlotEdits } from './components/slots'
import { recordEdit } from './history/edit'
import { collectSubtrees } from './history/subtree'
import { fitEnclosingGroupsWithUndo } from './structure/group/bounds'
import type { EditorContext } from './types'
import { pushCreatedSubtreesUndo } from './undo'

/** Where a pasted instance's copies go: the instance they came from, its new id, and its path. */
interface PasteScope {
  readonly source: string
  readonly owner: string
  readonly prefix: readonly string[]
}

type PasteOptions = {
  replaceSelection?: boolean
}

type PasteSnapshotOptions = PasteOptions & { destination?: PlacementDestination }

/** Whether a copy of the component under `parentId` is an instance of it: anywhere but a set. */
function copiesAsInstance(graph: SceneGraph, componentId: string, parentId: string): boolean {
  return (
    graph.getNode(componentId)?.type === 'COMPONENT' &&
    graph.getNode(parentId)?.type !== 'COMPONENT_SET'
  )
}

/** A clipboard tree's layers, the root first. */
function clipboardLayers(tree: ClipboardNodeTree): ClipboardNodeTree[] {
  return [tree, ...(tree.children ?? []).flatMap(clipboardLayers)]
}

/**
 * A copy of the layer under the same parent, keeping its name as Figma does. A main component
 * outside a component set duplicates as an instance of itself.
 */
export function duplicateNode(
  ctx: Pick<EditorContext, 'graph'>,
  node: SceneNode,
  parentId: string,
  position: Vector
): SceneNode | null {
  if (copiesAsInstance(ctx.graph, node.id, parentId)) {
    return ctx.graph.createInstance(node.id, parentId, { name: node.name, ...position })
  }
  return ctx.graph.cloneTree(node.id, parentId, { name: node.name, ...position })
}

export function createClipboardActions(ctx: EditorContext) {
  function duplicateSelected(selectedNodes: SceneNode[]) {
    // One undo step for the copies and any slot they claim.
    ctx.undo.runBatch('Duplicate', () => duplicateLayers(selectedNodes))
  }

  function duplicateLayers(selectedNodes: SceneNode[]) {
    const selectedSet = new Set(selectedNodes.map((n) => n.id))
    const stackIndex = (node: SceneNode) =>
      ctx.graph.getNode(node.parentId ?? ctx.state.currentPageId)?.childIds.indexOf(node.id) ?? -1
    // Copy in stacking order, not selection order, so the copies stack as their originals do.
    const topLevel = selectedNodes
      .filter((n) => !n.parentId || !selectedSet.has(n.parentId))
      .sort((a, b) => stackIndex(a) - stackIndex(b))
    const parents = topLevel.map((node) => node.parentId ?? ctx.state.currentPageId)
    if (!prepareSlotEdits(ctx, parents)) return
    recordEdit(ctx, { label: 'Duplicate', selection: 'restore' }, () =>
      duplicateInto(topLevel, parents)
    )
  }

  function duplicateInto(topLevel: readonly SceneNode[], parents: readonly string[]) {
    const newRootIds: string[] = []
    // The topmost layer each parent's copies came from.
    const topSource = new Map<string, number>()

    const placed: Rect[] = []
    for (const node of topLevel) {
      const parentId = node.parentId ?? ctx.state.currentPageId
      const position =
        topLevel.length === 1
          ? placementActions.duplicatePosition(node, placed)
          : { x: node.x, y: node.y }
      const sourceIndex = ctx.graph.getNode(parentId)?.childIds.indexOf(node.id) ?? -1
      const clone = duplicateNode(ctx, node, parentId, position)
      if (!clone) continue
      topSource.set(parentId, Math.max(topSource.get(parentId) ?? -1, sourceIndex))
      placed.push(getAxisAlignedBoundsInParent([clone], parentId, ctx.graph))
      newRootIds.push(clone.id)
    }

    // Figma stacks the copies directly above the topmost layer they copy, in their own order,
    // not on top of everything in the parent.
    const stacked = new Map<string, number>()
    const stacking = newRootIds.flatMap((id) => {
      const parentId = ctx.graph.getNode(id)?.parentId
      const top = parentId ? topSource.get(parentId) : undefined
      if (!parentId || top === undefined || top < 0) return []
      const offset = stacked.get(parentId) ?? 0
      stacked.set(parentId, offset + 1)
      return [{ id, parentId, index: top + 1 + offset }]
    })
    for (const { id, parentId, index } of stacking) ctx.graph.insertChildAt(id, parentId, index)
    if (newRootIds.length === 0) return
    // A copy joins its parent's flow and a hugging parent resizes.
    ctx.runLayoutForParents(parents)
    ctx.setSelectedIds(new Set(newRootIds))
  }

  /** Records layers already created as a paste of its own, selecting them. */
  function pushCreatedNodesUndo(
    created: string[],
    prevSelection: Set<string>,
    label = 'Paste',
    canvasRootId?: string
  ) {
    pushCreatedSubtreesUndo(ctx, label, created, prevSelection, undefined, undefined, canvasRootId)
  }

  async function pasteSnapshot(
    snapshot: ClipboardSnapshot,
    cursorPos?: Vector,
    options: PasteSnapshotOptions = {}
  ) {
    // Copy properties writes layers for Paste properties only, as in Figma.
    if (snapshot.properties) return
    const { destination } = options
    if (destination) assertPlacementDestination(ctx, destination)
    let created: string[] = []
    ctx.undo.runBatch('Paste', () => {
      const sameDocument = snapshot.sourceRootId === ctx.graph.rootId
      const dependencies = importClipboardDependenciesWithUndo(ctx, snapshot, destination?.pageId)
      created = pasteOpenPencilNodes(
        dependencies.nodes,
        snapshot.placement,
        snapshot.images,
        // Records from another document name its variables and modes, not the pasted ones.
        sameDocument ? snapshot.appliedBoundPaints : new Map(),
        dependencies.componentDependencies,
        cursorPos,
        options,
        sameDocument
      )
    })
    await fontActions.loadFontsForNodes(created)
  }

  /**
   * Paste a Figma clipboard payload. Returns the records it skipped, as opening the file would
   * have reported them (`readerDiagnostics`), so a partial paste can be told from a whole one.
   */
  async function pasteFromHTML(
    html: string,
    cursorPos?: Vector,
    options: PasteOptions = {}
  ): Promise<readonly FigReaderDiagnostic[]> {
    let diagnostics: readonly FigReaderDiagnostic[] = []
    const figma = await parseFigmaClipboard(html)
    if (figma?.assetType === 'STYLE_PROPERTIES') return diagnostics
    if (figma) {
      // One undo step for the paste and any slot it claims.
      const pasted = ctx.undo.runBatch('Paste', () => {
        const replacementTargets = options.replaceSelection ? selectedReplacementTargets(ctx) : []
        const pasteTarget = replacementTargets[0]?.parentId ?? resolvePasteTarget(ctx)
        if (!prepareSlotEdits(ctx, [pasteTarget])) return null
        const operation = prepareClipboardImport(figma.nodes, ctx.graph, pasteTarget, figma.blobs)
        diagnostics = operation.diagnostics
        const label = replacementTargets.length > 0 ? 'Paste to replace' : 'Paste'
        return recordEdit(ctx, { label, selection: 'restore' }, () => {
          let deliveryError: CommittedGraphEventError | undefined
          try {
            operation.commit()
          } catch (error) {
            if (!(error instanceof CommittedGraphEventError)) throw error
            deliveryError = error
          }
          const created = operation.plan.rootIds
          if (created.length === 0) return null

          if (replacementTargets.length > 0) {
            // The clipboard holds each layer as drawn on its canvas, and the import keeps that as
            // the layer's transform in the target's frame: turn it back, as the in-app paste does.
            const copied = created.flatMap((id) => {
              const node = ctx.graph.getNode(id)
              return node ? [getNodeLocalMatrix(node)] : []
            })
            placementActions.keepCanvasTransforms(created, copied)
            replaceTargetsWithCreated(ctx, created, replacementTargets)
          } else {
            placementActions.placeForeignPaste(created, pasteTarget, cursorPos)
            computeAllLayouts(ctx.graph, ctx.state.currentPageId)
            ctx.setSelectedIds(new Set(created))
          }
          return { created, deliveryError }
        })
      })
      if (!pasted) return diagnostics
      const { created, deliveryError } = pasted

      if (deliveryError) throw deliveryError
      await Promise.all([
        hydrateFigmaClipboardImages(figma.meta.fileKey, created),
        fontActions.loadFontsForNodes(created)
      ])
      ctx.requestRender()
    }
    return diagnostics
  }

  function pasteOpenPencilNodes(
    nodes: Array<ClipboardNodeTree>,
    placement: ClipboardPlacement,
    images: Map<string, Uint8Array>,
    applied: AppliedBoundPaints,
    dependencies: Array<ClipboardNodeTree> = [],
    cursorPos?: Vector,
    options: PasteSnapshotOptions = {},
    sameDocument = false
  ) {
    const { destination } = options
    const replacementTargets =
      options.replaceSelection && !destination ? selectedReplacementTargets(ctx) : []
    for (const [hash, bytes] of images) ctx.graph.images.set(hash, bytes)

    const created: string[] = []
    // Layers of their own get new ids up front, so instances pasted before the components they
    // show still name the new component layers.
    const copiedIds = new Map<string, string>()
    const issued = new Set<string>()
    /** The new ids of layers of their own. */
    const pastedIds = new Set<string>()
    const allocate = (source: ClipboardNodeTree) => {
      if (!isInstanceLayerId(source.id)) {
        const id = ctx.graph.nextNodeId(issued)
        copiedIds.set(source.id, id)
        pastedIds.add(id)
      }
      for (const child of source.children ?? []) allocate(child)
    }
    const remap = (id: string) => copiedIds.get(id) ?? id
    // A pasted instance swap value names a pasted component or one the document holds.
    const swapProperty = instanceSwapLookup(() => [
      ...[...dependencies, ...nodes].flatMap(clipboardLayers),
      ...ctx.graph.getAllNodes()
    ])
    /** What instances pasted for main components show, by the component layer each stands for. */
    const shownLayers = new Map<string, string>()
    const pastedEnd = (id: string, end: ConnectorEndpoint | null) => {
      if (!end?.nodeId) return end
      // A connector inside an instance keeps its component's ends, which change only when the
      // component is pasted too. Its path names the pasted component's layers by then.
      const definition = parseInstanceLayerId(id)?.path.at(-1)
      if (definition !== undefined && !pastedIds.has(definition)) return end
      const shown = shownLayers.get(end.nodeId)
      return shown ? endOnCopy(ctx.graph, end, shown) : { ...end, nodeId: remap(end.nodeId) }
    }
    const references = (source: ClipboardNodeTree, id: string) => ({
      componentId: source.componentId && remap(source.componentId),
      connectorStart: pastedEnd(id, source.connectorStart),
      connectorEnd: pastedEnd(id, source.connectorEnd),
      instanceOverrides: remapInstanceOverrideState(source.instanceOverrides, {
        node: remap,
        swapProperty,
        variable: (variableId) => variableId
      })
    })
    const pastedLayers: Array<[ClipboardNodeTree, string]> = []
    const createNodeTree = (
      source: ClipboardNodeTree,
      parentId: string,
      scope: PasteScope | null = null
    ) => {
      const { id: _id, childIds: _childIds, children = [], parentId: _parentId, ...rest } = source
      const address = parseInstanceLayerId(source.id)
      let id = copiedIds.get(source.id) ?? ctx.graph.nextNodeId(issued)
      let next = scope
      if (address && scope && scope.source === address.owner) {
        // A copy is renamed under the pasted instance, after the pasted component layers.
        id = instanceLayerId(scope.owner, address.path.slice(scope.prefix.length).map(remap))
      } else if (source.type === 'INSTANCE') {
        // A copy pasted without its instance is a layer of its own, and owns what it shows.
        next = { source: address?.owner ?? source.id, owner: id, prefix: address?.path ?? [] }
      }
      copiedIds.set(source.id, id)
      pastedLayers.push([source, id])
      ctx.graph.createNodeWithId(id, source.type, parentId, {
        ...structuredClone(rest),
        ...references(source, id),
        childIds: []
      })
      for (const child of children) createNodeTree(child, id, next)
      return id
    }

    const { requestedTarget, returningTo } = destination
      ? { requestedTarget: destination.parentId, returningTo: null }
      : requestedPasteTarget(
          ctx,
          placement.sources.map((source) => source?.id ?? null),
          replacementTargets[0]?.parentId ?? null,
          !!cursorPos
        )
    // A main component of this document pastes as an instance of it, as it duplicates, so it
    // counts as a reference when the target is checked for cycles.
    const liveComponentIds = new Set(
      nodes.filter((node) => livePastedComponent(ctx.graph, node, sameDocument)).map(({ id }) => id)
    )
    const pasteTarget = cycleSafePasteTarget(
      ctx.graph,
      requestedTarget,
      [...nodes, ...dependencies],
      liveComponentIds
    )
    if (!prepareSlotEdits(ctx, [pasteTarget])) return created
    const asInstances = new Set(
      [...liveComponentIds].filter((id) => copiesAsInstance(ctx.graph, id, pasteTarget))
    )
    for (const source of [...dependencies, ...nodes])
      if (!asInstances.has(source.id)) allocate(source)
    const label = replacementTargets.length > 0 ? 'Paste to replace' : 'Paste'
    const pageId = destination?.pageId ?? ctx.state.currentPageId
    const selectCreated = !destination || showsPlacementDestination(ctx, destination)
    const selection = destination
      ? {
          before: [...(selectCreated ? ctx.state.selectedIds : destination.selection)],
          after: created,
          canvasRootId: destination.rootId
        }
      : 'restore'
    return recordEdit(ctx, { label, pageId, selection }, () => {
      const dependencyRootIds: string[] = []
      for (const dependency of dependencies)
        dependencyRootIds.push(createNodeTree(dependency, pageId))
      for (const node of nodes) {
        // Figma shows the component as it is now, not as it was copied.
        const instance = asInstances.has(node.id)
          ? ctx.graph.createInstance(node.id, pasteTarget)
          : null
        if (instance) {
          shownLayers.set(node.id, instance.id)
          for (const layer of (node.children ?? []).flatMap(clipboardLayers)) {
            const shown = copyLayerId(ctx.graph, instanceScope(instance), layer)
            if (ctx.graph.getNode(shown)) shownLayers.set(layer.id, shown)
          }
        }
        created.push(instance ? instance.id : createNodeTree(node, pasteTarget))
      }
      // A copy's id is known once its instance is pasted, so a layer pasted before it that names
      // it, such as an instance of a component copied inside another instance, names it now.
      for (const [source, id] of pastedLayers) {
        const node = ctx.graph.getNode(id)
        const resolved = references(source, id)
        const changed = node && omitBy(resolved, (value, key) => isEqual(node[key], value))
        if (changed && !isEmptyObject(changed)) ctx.graph.updateNode(id, changed)
      }
      keepPastedBoundPaints(ctx.graph, copiedIds, applied)
      if (created.length === 0) return created
      placementActions.keepCanvasTransforms(created, placement.transforms)

      if (replacementTargets.length > 0) {
        replaceTargetsWithCreated(ctx, created, replacementTargets)
        return created
      }

      if (cursorPos) placementActions.centerNodesAtCanvasPoint(created, cursorPos)
      else if (returningTo === pasteTarget) placementActions.placeReturned(created)
      else placementActions.placePasted(created, placement, pasteTarget, requestedTarget)
      computeAllLayouts(ctx.graph, pageId)
      if (selectCreated) ctx.setSelectedIds(new Set(created))
      return created
    })
  }

  function missingImageHashes(nodeIds: string[]) {
    const hashes = new Set<string>()
    for (const node of collectSubtrees(ctx.graph, nodeIds)) {
      for (const imageHash of layerImageHashes(node)) {
        if (!ctx.graph.images.has(imageHash)) {
          hashes.add(imageHash)
        }
      }
    }
    return [...hashes]
  }

  async function hydrateFigmaClipboardImages(fileKey: string, nodeIds: string[]) {
    const hashes = missingImageHashes(nodeIds)
    if (hashes.length === 0) return

    const resolver = ctx.resolveFigmaClipboardImages
    if (resolver) {
      try {
        const images = await resolver(fileKey, hashes)
        for (const hash of hashes) {
          const bytes = images.get(hash)
          if (bytes) ctx.graph.images.set(hash, bytes)
        }
      } catch (error) {
        console.warn('Failed to fetch Figma clipboard images', error)
      }
    }

    const missing = missingImageHashes(nodeIds).length
    if (missing > 0) {
      ctx.emitEditorEvent('clipboard:images-missing', {
        total: hashes.length,
        missing,
        fetchAttempted: Boolean(resolver)
      })
    }
  }

  function warnMissingImages(nodeIds: string[]) {
    return missingImageHashes(nodeIds).length > 0
  }

  /**
   * Deletes layers with their children as one undo step, skipping locked ones and, as in Figma,
   * layers of an instance outside its slots. Deleted layers leave the selection, and undo
   * restores the selection from before.
   */
  function deleteNodes(nodeIds: Iterable<string>, nextSelection?: ReadonlySet<string>) {
    // One undo step for the delete and any slot it claims.
    ctx.undo.runBatch('Delete', () => deleteLayers(nodeIds, nextSelection))
  }

  /** Whether a delete removes this layer: one that is unlocked and may leave its parent. */
  function deletable(id: string): boolean {
    const node = ctx.graph.getNode(id)
    if (!node || node.locked) return false
    return acceptsChildren(ctx, node.parentId ?? ctx.state.currentPageId)
  }

  function deleteLayers(nodeIds: Iterable<string>, nextSelection?: ReadonlySet<string>) {
    const requested = [...nodeIds].filter(deletable)
    // Connectors go with a layer they attach to, as in FigJam; one that stays keeps them, as does
    // a main component the delete keeps for its instances.
    const used = new Set(usedMainComponents(ctx.graph, requested).map((node) => node.id))
    const attached = attachedConnectors(ctx.graph, requested, used).map((node) => node.id)
    const entries: Array<{ id: string; parentId: string }> = []
    for (const id of uniq([...requested, ...attached])) {
      const node = ctx.graph.getNode(id)
      if (!node || !deletable(id)) continue
      entries.push({ id, parentId: node.parentId ?? ctx.state.currentPageId })
    }
    if (entries.length === 0) return
    const parentIds = entries.map((entry) => entry.parentId)
    prepareSlotEdits(ctx, parentIds)

    const prevSelection = [...ctx.state.selectedIds]
    // What stays selected leaves out the deleted layers, those kept for instances among them.
    const deletedIds = new Set(entries.map((entry) => entry.id))
    const survivors = prevSelection.filter(
      (id) => !ctx.graph.closest(id, (node) => deletedIds.has(node.id))
    )
    const selectionAfter = recordEdit(ctx, { label: 'Delete', selection: 'restore' }, () => {
      // A main component that instances elsewhere still use moves to the internal page instead.
      const kept = keepUsedMainComponents(ctx.graph, [...deletedIds])
      for (const { id } of entries) if (!kept.has(id)) ctx.graph.deleteNode(id)
      ctx.runLayoutForParents(parentIds)
      const after = nextSelection ?? new Set(survivors.filter((id) => ctx.graph.getNode(id)))
      ctx.setSelectedIds(new Set(after))
      return after
    })
    // Groups shrink to the layers left in them, and one left empty goes, in the same undo step,
    // which `deleteNodes` batches.
    fitEnclosingGroupsWithUndo(ctx, parentIds)
    ctx.setSelectedIds(new Set(selectionAfter))
  }

  function deleteSelected() {
    deleteNodes(ctx.state.selectedIds, new Set())
  }

  const copyActions = createClipboardCopyActions(ctx)
  const exportActions = createClipboardExportActions(ctx)
  const fontActions = createClipboardFontActions(ctx)
  const assetActions = createClipboardAssetActions(ctx, pushCreatedNodesUndo)
  const placementActions = createClipboardPlacementActions(ctx)
  const webActions = createClipboardWebActions(ctx, {
    pushCreatedNodesUndo,
    loadFontsForNodes: fontActions.loadFontsForNodes
  })

  return {
    collectSubtrees,
    ...placementActions,
    ...fontActions,
    duplicateSelected,
    duplicateNode: (node: SceneNode, parentId: string, position: Vector) =>
      duplicateNode(ctx, node, parentId, position),
    ...copyActions,
    capturePlacementDestination: (parentId?: string) => capturePlacementDestination(ctx, parentId),
    pasteSnapshot,
    pasteFromHTML,
    warnMissingImages,
    deleteNodes,
    deleteSelected,
    ...assetActions,
    ...webActions,
    ...createClipboardSketchActions(),
    ...exportActions
  }
}
