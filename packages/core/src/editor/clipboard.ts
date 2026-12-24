import { compact, isEmptyObject, isEqual, omit, omitBy, uniq } from 'es-toolkit'

import { parseFigmaClipboard } from '@open-pencil/fig/clipboard'
import { CommittedGraphEventError, type SceneGraph, type SceneNode } from '@open-pencil/scene-graph'
import { attachedConnectors } from '@open-pencil/scene-graph/connectors'
import {
  getAxisAlignedBoundsInParent,
  getNodeLocalMatrix
} from '@open-pencil/scene-graph/coordinate'
import {
  createInstanceLike,
  instanceLayerId,
  isInstanceLayerId,
  keepUsedMainComponents,
  mainSafeParent,
  outermostMainComponents,
  parseInstanceLayerId,
  shownCopyOverrides,
  shownMainComponent,
  usedMainComponents
} from '@open-pencil/scene-graph/instances'
import {
  instanceSwapLookup,
  remapInstanceOverrideState,
  type InstanceOverrideState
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
import { createPastedConnectorEnds } from './clipboard/paste/connectors'
import { replaceTargetsWithCreated, selectedReplacementTargets } from './clipboard/paste/replace'
import {
  cycleSafePasteTarget,
  livePastedComponents,
  type LiveComponents,
  mainSafePasteTarget,
  requestedPasteTarget,
  resolvePasteTarget,
  stackAboveRequested
} from './clipboard/paste/target'
import { createClipboardPlacementActions, type ClipboardPlacement } from './clipboard/placement'
import { createClipboardSketchActions } from './clipboard/sketch'
import { clipboardLayers, type ClipboardNodeTree } from './clipboard/snapshot'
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

/** Whether a copy of the component under `parentId` is an instance of it: anywhere but a set. */
function copiesAsInstance(graph: SceneGraph, componentId: string, parentId: string): boolean {
  return (
    graph.getNode(componentId)?.type === 'COMPONENT' &&
    graph.getNode(parentId)?.type !== 'COMPONENT_SET'
  )
}

/**
 * A copy of the layer under the same parent, keeping its name as Figma does. A main component
 * outside a component set duplicates as an instance of itself, and the copy of one an instance
 * shows as an instance of the main component with what is overridden on it.
 */
export function duplicateNode(
  ctx: Pick<EditorContext, 'graph'>,
  node: SceneNode,
  parentId: string,
  position: Vector
): SceneNode | null {
  const main = shownMainComponent(ctx.graph, node)
  if (main) {
    const overrides = shownCopyOverrides(ctx.graph, node, main)
    return createInstanceLike(ctx.graph, main.id, parentId, { ...node, ...position }, overrides)
  }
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
    const currentId = prepareSlotEdits(ctx, parents)
    if (!currentId) return
    recordEdit(ctx, { label: 'Duplicate', selection: 'restore' }, () =>
      duplicateInto(
        compact(topLevel.map((node) => ctx.graph.getNode(currentId(node.id)))),
        parents.map(currentId)
      )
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
  function pushCreatedNodesUndo(created: string[], prevSelection: Set<string>, label = 'Paste') {
    pushCreatedSubtreesUndo(ctx, label, created, prevSelection)
  }

  async function pasteSnapshot(
    snapshot: ClipboardSnapshot,
    cursorPos?: Vector,
    options: PasteOptions = {}
  ) {
    // Copy properties writes layers for Paste properties only, as in Figma.
    if (snapshot.properties) return
    let created: string[] = []
    ctx.undo.runBatch('Paste', () => {
      const sameDocument = snapshot.sourceRootId === ctx.graph.rootId
      const dependencies = importClipboardDependenciesWithUndo(ctx, snapshot)
      created = pasteOpenPencilNodes(
        dependencies.nodes,
        snapshot.placement,
        snapshot.images,
        // Records from another document name its variables and modes, not the pasted ones.
        sameDocument ? snapshot.appliedBoundPaints : new Map(),
        dependencies.componentDependencies,
        cursorPos,
        options,
        sameDocument ? snapshot.shownCopies : null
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
        const requestedBefore = replacementTargets[0]?.parentId ?? resolvePasteTarget(ctx)
        const operation = prepareClipboardImport(
          figma.nodes,
          ctx.graph,
          (source, rootIds) =>
            rootIds.some((id) => outermostMainComponents(source, id).length > 0)
              ? mainSafeParent(ctx.graph, requestedBefore)
              : requestedBefore,
          figma.blobs
        )
        const pasteTarget = operation.parentId
        const edited =
          replacementTargets.length > 0 ? [pasteTarget, requestedBefore] : [pasteTarget]
        const currentId = prepareSlotEdits(ctx, edited)
        if (!currentId) {
          return null
        }
        const requestedTarget = currentId(requestedBefore)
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
          if (pasteTarget !== requestedTarget) {
            stackAboveRequested(ctx.graph, created, requestedTarget)
          }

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
            placementActions.placeForeignPaste(created, pasteTarget, cursorPos, requestedTarget)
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
    options: PasteOptions = {},
    ownShownCopies: ClipboardSnapshot['shownCopies'] | null = null
  ) {
    const replacementTargets = options.replaceSelection ? selectedReplacementTargets(ctx) : []
    for (const [hash, bytes] of images) ctx.graph.images.set(hash, bytes)

    const created: string[] = []
    // Layers of their own get new ids up front, so instances pasted before the components they
    // show still name the new component layers.
    const copiedIds = new Map<string, string>()
    const issued = new Set<string>()
    /** The new ids of layers of their own. */
    const pastedIds = new Set<string>()
    const asInstances = new Map<string, string>()
    const allocate = (source: ClipboardNodeTree) => {
      if (asInstances.has(source.id)) {
        return
      }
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
    const { recordPastedInstance, pastedEnds } = createPastedConnectorEnds(ctx.graph, {
      issued: pastedIds,
      remap
    })
    const remapOverrides = (overrides: InstanceOverrideState) =>
      remapInstanceOverrideState(overrides, {
        node: remap,
        swapProperty,
        variable: (variableId) => variableId
      })
    const references = (source: ClipboardNodeTree, id: string) => ({
      componentId: source.componentId && remap(source.componentId),
      ...pastedEnds(source, id),
      instanceOverrides: remapOverrides(source.instanceOverrides)
    })
    const createLiveInstance = (
      componentId: string,
      source: ClipboardNodeTree,
      parentId: string
    ) => {
      const shown = ownShownCopies?.get(source.id)
      return createInstanceLike(
        ctx.graph,
        componentId,
        parentId,
        omit(source, ['children']),
        shown && remapOverrides(shown)
      )
    }
    const pastedLayers: Array<[ClipboardNodeTree, string]> = []
    const createNodeTree = (
      source: ClipboardNodeTree,
      parentId: string,
      scope: PasteScope | null = null
    ) => {
      const componentId = asInstances.get(source.id)
      const instance = componentId && createLiveInstance(componentId, source, parentId)
      if (instance) {
        recordPastedInstance(source, instance)
        return instance.id
      }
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

    const { requestedTarget: requestedBefore, returningTo } = requestedPasteTarget(
      ctx,
      placement.sources.map((source) => source?.id ?? null),
      replacementTargets[0]?.parentId ?? null,
      !!cursorPos
    )
    // A main component of this document pastes as an instance of it, as it duplicates, so it
    // counts as a reference when the target is checked for cycles.
    const liveComponents: LiveComponents = ownShownCopies
      ? livePastedComponents(ctx.graph, nodes, requestedBefore)
      : new Map()
    const mainSafeTarget = mainSafePasteTarget(ctx.graph, requestedBefore, nodes, liveComponents)
    const targetBefore = cycleSafePasteTarget(
      ctx.graph,
      mainSafeTarget,
      [...nodes, ...dependencies],
      liveComponents
    )
    const edited = replacementTargets.length > 0 ? [targetBefore, requestedBefore] : [targetBefore]
    const currentId = prepareSlotEdits(ctx, edited)
    if (!currentId) {
      return created
    }
    const pasteTarget = currentId(targetBefore)
    const requestedTarget = currentId(requestedBefore)
    for (const [pastedId, componentId] of liveComponents) {
      if (copiesAsInstance(ctx.graph, componentId, pasteTarget)) {
        asInstances.set(pastedId, componentId)
      }
    }
    for (const source of [...dependencies, ...nodes]) {
      allocate(source)
    }
    const label = replacementTargets.length > 0 ? 'Paste to replace' : 'Paste'
    return recordEdit(ctx, { label, selection: 'restore' }, () => {
      const dependencyRootIds: string[] = []
      for (const dependency of dependencies)
        dependencyRootIds.push(createNodeTree(dependency, ctx.state.currentPageId))
      for (const node of nodes) {
        const componentId = asInstances.get(node.id)
        // Figma shows the component as it is now, not as it was copied. The copy of one an
        // instance shows keeps what is overridden on it, which `createNodeTree` gives it.
        const instance =
          componentId && !ownShownCopies?.has(node.id)
            ? ctx.graph.createInstance(componentId, pasteTarget)
            : null
        if (instance) {
          recordPastedInstance(node, instance)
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
      if (mainSafeTarget !== requestedBefore) {
        stackAboveRequested(ctx.graph, created, requestedTarget)
      }
      placementActions.keepCanvasTransforms(created, placement.transforms)

      if (replacementTargets.length > 0) {
        replaceTargetsWithCreated(ctx, created, replacementTargets)
        return created
      }

      if (cursorPos) placementActions.centerNodesAtCanvasPoint(created, cursorPos)
      else if (returningTo === targetBefore) placementActions.placeReturned(created)
      else placementActions.placePasted(created, placement, pasteTarget, requestedTarget)
      computeAllLayouts(ctx.graph, ctx.state.currentPageId)
      ctx.setSelectedIds(new Set(created))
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
    const currentId = prepareSlotEdits(
      ctx,
      entries.map((entry) => entry.parentId)
    )
    if (!currentId) return
    const parentIds = entries.map((entry) => currentId(entry.parentId))

    const prevSelection = [...ctx.state.selectedIds]
    // What stays selected leaves out the deleted layers, those kept for instances among them.
    const deletedIds = new Set(entries.map((entry) => currentId(entry.id)))
    const survivors = prevSelection.filter(
      (id) => !ctx.graph.closest(id, (node) => deletedIds.has(node.id))
    )
    const selectionAfter = recordEdit(ctx, { label: 'Delete', selection: 'restore' }, () => {
      // A main component that instances elsewhere still use moves to the internal page instead.
      const kept = keepUsedMainComponents(ctx.graph, [...deletedIds])
      for (const id of deletedIds) if (!kept.has(id)) ctx.graph.deleteNode(id)
      ctx.runLayoutForParents(parentIds)
      const after = new Set(
        nextSelection
          ? [...nextSelection].map(currentId)
          : survivors.filter((id) => ctx.graph.getNode(id))
      )
      ctx.setSelectedIds(after)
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
