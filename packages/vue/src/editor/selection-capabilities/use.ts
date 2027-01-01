import { computed, shallowRef } from 'vue'

import { canMakeBooleanSourceNode, layersToOutline } from '@open-pencil/core/canvas'
import { takesSkew } from '@open-pencil/core/geometry'
import { hasNodeFillSource } from '@open-pencil/scene-graph/paints'

import { useEditorEvent } from '#vue/editor/events/use'
import { selectedNodesAsShown } from '#vue/editor/selection-state/nodes'
import { useSelectionState } from '#vue/editor/selection-state/use'
import { useSceneComputed } from '#vue/internal/scene-computed/use'

/**
 * Returns reactive booleans describing which selection-dependent actions are
 * currently available.
 *
 * This is useful for menus, toolbars, shortcuts, and action buttons that need
 * command-friendly capability checks.
 */
export function useSelectionCapabilities() {
  const selection = useSelectionState()
  const { editor, selectedIds, selectedNode, selectedCount, hasSelection } = selection
  // A change counter, not the undo manager itself: an editor that follows the active document
  // must answer for the document that is active now.
  const historyVersion = shallowRef(0)
  useEditorEvent('history:changed', () => {
    historyVersion.value++
  })

  const selectedNodesCanFlatten = useSceneComputed(() => {
    const nodes = editor.getSelectedNodes()
    return nodes.length > 0 && nodes.every((node) => canMakeBooleanSourceNode(node, editor.graph))
  })
  const hasSelectedFills = useSceneComputed(() => {
    const shown = selectedNodesAsShown(editor)
    return shown.some((node) => {
      const original = editor.graph.getNode(node.id)
      const range =
        editor.state.editingTextId === node.id ? editor.textEditor?.getSelectionRange() : null
      if (range) return node.fills.length > 0
      return Boolean(original && hasNodeFillSource(editor.graph, original))
    })
  })

  return {
    selectedIds,
    selectedNode,
    canCopy: computed(() => hasSelection.value),
    canCut: computed(() => hasSelection.value),
    canPaste: computed(() => true),
    canDelete: computed(() => hasSelection.value),
    canDuplicate: computed(() => hasSelection.value),
    canExportSelection: computed(() => hasSelection.value),
    canGroup: computed(() => hasSelection.value),
    canFrameSelection: computed(() => hasSelection.value),
    canWrapInSection: useSceneComputed(() => editor.canWrapSelectionInSection()),
    canUngroup: selection.canUngroup,
    canCreateComponent: computed(() => hasSelection.value),
    canCreateComponentSet: selection.canCreateComponentSet,
    canDetachInstance: computed(
      () => selection.isInstance.value || selection.isCodeComponent.value
    ),
    canDetachIcon: computed(() => selection.isIcon.value),
    canWrapInAutoLayout: computed(() => hasSelection.value),
    canToggleMask: computed(() => hasSelection.value),
    canBringToFront: computed(() => hasSelection.value),
    canSendToBack: computed(() => hasSelection.value),
    canToggleVisibility: computed(() => hasSelection.value),
    canToggleLock: computed(() => hasSelection.value),
    canFlip: computed(() => hasSelection.value),
    canLayIsometric: selection.canLayIsometric,
    canLayFlat: useSceneComputed(() =>
      editor.getSelectedNodes().some((node) => node.skew !== 0 && takesSkew(editor.graph, node))
    ),
    canDistribute: useSceneComputed(() => editor.canDistributeNodes([...editor.state.selectedIds])),
    canArrange: useSceneComputed(() => editor.canArrangeNodes([...editor.state.selectedIds])),
    canAutoArrange: useSceneComputed(() =>
      editor.canAutoArrangeNodes([...editor.state.selectedIds])
    ),
    canBooleanOperation: computed(() => selectedCount.value >= 2 && selectedNodesCanFlatten.value),
    canFlatten: computed(() => selectedNodesCanFlatten.value),
    canOutlineStroke: useSceneComputed(
      () => layersToOutline(editor.getSelectedNodes(), editor.graph).length > 0
    ),
    canRemoveFill: hasSelectedFills,
    canRemoveStroke: useSceneComputed(() =>
      editor.getSelectedNodes().some((node) => node.strokes.length > 0)
    ),
    canSwapFillAndStroke: useSceneComputed(
      () =>
        hasSelectedFills.value || editor.getSelectedNodes().some((node) => node.strokes.length > 0)
    ),
    canGoToMainComponent: computed(() => selection.isInstance.value),
    canCreateInstance: computed(() => selectedNode.value?.type === 'COMPONENT'),
    canCreateSlot: selection.canCreateSlot,
    canSetAsThumbnail: computed(() => selection.thumbnailAction.value === 'set'),
    canRestoreDefaultThumbnail: computed(() => selection.thumbnailAction.value === 'restore'),
    canMoveToPage: useSceneComputed(() => hasSelection.value && editor.graph.getPages().length > 1),
    canSelectAll: useSceneComputed(
      () => editor.graph.getChildren(editor.state.currentPageId).length > 0
    ),
    // A pen point or a path change not yet recorded becomes a step when undo runs, so undo stays
    // on while the pen draws or a path is open.
    canUndo: useSceneComputed(
      () =>
        historyVersion.value >= 0 &&
        (editor.state.penState != null || editor.state.nodeEditState != null || editor.undo.canUndo)
    ),
    canRedo: useSceneComputed(() => historyVersion.value >= 0 && editor.undo.canRedo),
    canZoomToSelection: computed(() => hasSelection.value)
  }
}
