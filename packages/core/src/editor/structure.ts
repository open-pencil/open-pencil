import type { SceneNode } from '@open-pencil/scene-graph'
import { generatedFrameKind } from '@open-pencil/scene-graph/generated'
import { canMoveLayerInto, type CurrentId } from '@open-pencil/scene-graph/instances'
import { defaultNodeName } from '@open-pencil/scene-graph/node-defaults'
import type { Vector } from '@open-pencil/scene-graph/primitives'
import { renameChanges } from '@open-pencil/scene-graph/text'

import { acceptingParent, acceptsChildren, prepareSlotEdits } from '#core/editor/components/slots'
import { recordEdit } from '#core/editor/history/edit'
import { fitEnclosingGroupsWithUndo } from '#core/editor/structure/group/bounds'

import { layerTheme, newLayerDefaults } from './shapes/defaults'
import { wrapInAutoLayout as wrapInAutoLayoutImpl } from './structure/auto-layout-wrap'
import {
  booleanOperationSelected as booleanOperationSelectedImpl,
  type BooleanOperation
} from './structure/boolean'
import {
  sharedParentId,
  wrapEachParent,
  wrapSelectionInContainer as wrapSelectionInContainerImpl
} from './structure/container-wrap'
import { flattenSelected as flattenSelectedImpl } from './structure/flatten'
import { canUngroupNode, ungroupSelected as ungroupImpl } from './structure/group/ungroup'
import { createLayerTypeActions } from './structure/layer-type'
import { outlineStrokeSelected as outlineStrokeSelectedImpl } from './structure/outline-stroke'
import { previewRenamedNodes, type RenameSelectionOptions } from './structure/rename'
import { createStructureReorderActions } from './structure/reorder'
import { handleScaleReplay, scaleLayers } from './structure/scale'
import { createStructureStateActions } from './structure/state'
import type { EditorContext } from './types'

export function createStructureActions(ctx: EditorContext) {
  handleScaleReplay(ctx)
  const reorderActions = createStructureReorderActions(ctx)
  const stateActions = createStructureStateActions(ctx)
  const layerTypeActions = createLayerTypeActions(ctx)

  function isTopLevel(parentId: string | null): boolean {
    return !parentId || parentId === ctx.graph.rootId || parentId === ctx.state.currentPageId
  }

  function movableInto(nodeIds: readonly string[], newParentId: string): string[] {
    const parent = ctx.graph.getNode(newParentId)
    // Sections only go into pages and other sections.
    return nodeIds.filter(
      (id) =>
        (ctx.graph.getNode(id)?.type !== 'SECTION' ||
          !parent ||
          parent.type === 'CANVAS' ||
          parent.type === 'SECTION') &&
        canMoveLayerInto(ctx.graph, id, newParentId)
    )
  }

  /**
   * Readies `reparentNodes` for these layers without moving them: the slots it edits become their
   * instances' own, and layers can take new ids, which the function returned gives. Null when the
   * move would be refused. A drag calls it before it writes positions, so undo restores them.
   */
  function prepareReparent(nodeIds: readonly string[], newParentId: string): CurrentId | null {
    const movable = movableInto(nodeIds, newParentId)
    if (movable.length === 0) return (id) => id
    const parents = new Set([newParentId])
    for (const id of movable) {
      const current = ctx.graph.getNode(id)?.parentId
      if (current && current !== newParentId) parents.add(current)
    }
    return prepareSlotEdits(ctx, parents)
  }

  /**
   * Moves layers under a new parent; refuses the locked part of an instance, and a layer that
   * would make a component contain itself or put a main component in an instance, as Figma does.
   */
  function reparentNodes(nodeIds: string[], newParentId: string): boolean {
    const movable = movableInto(nodeIds, newParentId)
    const currentId = prepareReparent(movable, newParentId)
    if (!currentId) return false
    for (const id of movable) ctx.graph.reparentNode(currentId(id), currentId(newParentId))
    return true
  }

  function wrapSelectionInContainer(
    containerType: 'GROUP' | 'FRAME' | 'COMPONENT' | 'COMPONENT_SET',
    selectedNodes: SceneNode[],
    extraProps?: Partial<SceneNode>
  ) {
    return wrapSelectionInContainerImpl(ctx, containerType, selectedNodes, extraProps)
  }

  function wrapInAutoLayout(selectedNodes: SceneNode[]) {
    return wrapInAutoLayoutImpl(ctx, selectedNodes)
  }

  function groupSelected(selectedNodes: SceneNode[]) {
    return wrapEachParent(ctx, 'GROUP', selectedNodes)
  }

  /** Figma frames a selection without a fill or clipping, unlike a drawn frame. */
  function frameSelection(selectedNodes: SceneNode[]) {
    return wrapEachParent(ctx, 'FRAME', selectedNodes)
  }

  /**
   * Whether layers can go in a new section: siblings on a page or in a section, where sections
   * live. Toolbars ask while they draw, so it reads the parent without claiming anything.
   */
  function canWrapInSection(selectedNodes: SceneNode[]) {
    const parentId = sharedParentId(ctx, selectedNodes)
    const parent = parentId ? ctx.graph.getNode(parentId) : undefined
    return parent?.type === 'CANVAS' || parent?.type === 'SECTION'
  }

  /**
   * Wraps layers in a new section with room around them, as FigJam's selection toolbar does,
   * painted as a drawn section is.
   */
  function wrapInSection(selectedNodes: SceneNode[]) {
    if (!canWrapInSection(selectedNodes)) return null
    return wrapSelectionInContainerImpl(
      ctx,
      'SECTION',
      selectedNodes,
      newLayerDefaults('SECTION', layerTheme(ctx.state))
    )
  }

  function booleanOperationSelected(selectedNodes: SceneNode[], operation: BooleanOperation) {
    return booleanOperationSelectedImpl(ctx, selectedNodes, operation)
  }

  function ungroupSelected(selectedNodes: SceneNode[]) {
    return ungroupImpl(ctx, selectedNodes)
  }

  /** Whether Ungroup takes any of these layers apart: a group, frame, boolean, or section. */
  function canUngroup(selectedNodes: SceneNode[]) {
    return selectedNodes.some((node) => canUngroupNode(ctx, node))
  }

  function flattenSelected(selectedNodes: SceneNode[]) {
    return flattenSelectedImpl(ctx, selectedNodes)
  }

  function outlineStrokeSelected(selectedNodes: SceneNode[]) {
    return outlineStrokeSelectedImpl(ctx, selectedNodes)
  }

  function moveToPage(pageId: string) {
    const targetPage = ctx.graph.getNode(pageId)
    if (targetPage?.type !== 'CANVAS') return
    // Where each layer was, read before any of them moves: put back in this order, each lands at
    // its own index again.
    const origins = [...ctx.state.selectedIds]
      .flatMap((id) => {
        const node = ctx.graph.getNode(id)
        const parent = node?.parentId ? ctx.graph.getNode(node.parentId) : undefined
        if (!node || !parent || parent.id === pageId) return []
        const index = parent.childIds.indexOf(id)
        return [{ id, parentId: parent.id, index }]
      })
      .sort((a, b) => a.index - b.index)
    if (origins.length === 0) return
    const parentIds = origins.map((origin) => origin.parentId)
    // Groups the layers left shrink to the rest, or go when empty, in the same undo step.
    ctx.undo.runBatch('Move to page', () => {
      recordEdit(ctx, { label: 'Move to page', selection: 'keep' }, () => {
        for (const { id } of origins) ctx.graph.reparentNode(id, pageId)
        ctx.runLayoutForParents(parentIds)
      })
      ctx.setSelectedIds(new Set())
      fitEnclosingGroupsWithUndo(ctx, parentIds)
    })
  }

  function selectedNodes(): SceneNode[] {
    return [...ctx.state.selectedIds]
      .map((id) => ctx.graph.getNode(id))
      .filter((node): node is SceneNode => node != null)
  }

  function previewRenameSelected(options: RenameSelectionOptions) {
    return previewRenamedNodes(selectedNodes(), options)
  }

  function renameSelected(options: RenameSelectionOptions) {
    const nodes = selectedNodes()
    if (nodes.length === 0) return
    const preview = previewRenamedNodes(nodes, options)
    if (preview.error) return
    const renamed = nodes.filter((node) => preview.names.has(node.id))
    recordEdit(ctx, { label: 'Rename selection', selection: 'keep' }, () => {
      for (const node of renamed) {
        ctx.graph.updateNode(node.id, renameChanges(node, preview.names.get(node.id) ?? node.name))
      }
    })
  }

  function renameNode(id: string, name: string) {
    const node = ctx.graph.getNode(id)
    if (!node) return
    const next = name.trim() || defaultNodeName(node.type)
    if (next === node.name) return
    // A layer named by its text, as a text layer or a sticky note is, keeps the name it is given.
    const renamed = generatedFrameKind(node)?.namedByText
      ? { name: next, autoRename: false }
      : renameChanges(node, next)
    recordEdit(ctx, { label: 'Rename', selection: 'keep' }, () => ctx.graph.updateNode(id, renamed))
  }

  return {
    isTopLevel,
    acceptsChildren: (parentId: string) => acceptsChildren(ctx, parentId),
    acceptingParent: (parentId: string) => acceptingParent(ctx, parentId),
    fitEnclosingGroups: (parentIds: Iterable<string>) => fitEnclosingGroupsWithUndo(ctx, parentIds),
    ...reorderActions,
    /** Scales these layers evenly about a canvas point, as Figma's Scale tool does. */
    scaleLayers: (nodes: readonly SceneNode[], scale: number, anchor: Vector) =>
      scaleLayers(ctx, nodes, scale, anchor),
    prepareReparent,
    reparentNodes,
    wrapSelectionInContainer,
    wrapInAutoLayout,
    groupSelected,
    frameSelection,
    canWrapInSection,
    wrapInSection,
    ...layerTypeActions,
    booleanOperationSelected,
    ungroupSelected,
    canUngroup,
    flattenSelected,
    outlineStrokeSelected,
    ...stateActions,
    moveToPage,
    previewRenameSelected,
    renameSelected,
    renameNode
  }
}
