import { computed, ref, shallowRef, triggerRef } from 'vue'

import {
  type EditorState,
  type EditorViewState,
  copyEditorViewState,
  pickEditorViewState
} from '@open-pencil/core'
import type { SceneGraph } from '@open-pencil/scene-graph'
import { holdsInspectedLayer } from '@open-pencil/scene-graph/generated'

import {
  closePaneNode,
  containsPane,
  leafPaneIds,
  MAX_VISIBLE_CANVAS_PANES,
  paneCount,
  splitPaneNode,
  updateSplitSizes
} from './split-tree'
import type { CanvasSplitNode, SplitDirection } from './split-tree'
import { cloneCanvasPaneState, createCanvasPaneState } from './state'
import type { CanvasPaneState } from './state'

export function createCanvasPaneRegistry(state: EditorState, graph: () => SceneGraph) {
  let nextPaneIndex = 1
  let nextSplitIndex = 1
  const initialPane = createCanvasPaneState(`pane-${nextPaneIndex++}`, state)
  const panes = shallowRef(new Map([[initialPane.id, initialPane]]))
  const activePaneId = ref(initialPane.id)
  const splitTree = ref<CanvasSplitNode>({ type: 'pane', paneId: initialPane.id })
  const visiblePaneCount = computed(() => paneCount(splitTree.value))

  function getPane(paneId: string): CanvasPaneState | undefined {
    return panes.value.get(paneId)
  }

  function syncPaneFromState(pane: CanvasPaneState): void {
    Object.assign(pane, copyEditorViewState(pickEditorViewState(state)))
  }

  function syncStateFromPane(pane: CanvasPaneState): void {
    Object.assign(state, copyEditorViewState(pane))
    // The layers the pane had selected may have been replaced while another pane was active.
    state.inspecting = holdsInspectedLayer(graph(), state.selectedIds)
  }

  function getPaneRenderState(paneId: string): EditorState {
    const pane = getPane(paneId)
    if (!pane || paneId === activePaneId.value) return state
    return { ...state, ...pane } satisfies EditorState
  }

  /**
   * What a pane shows now. The active pane is drawn from the editor state and copies it only when
   * another pane becomes active, so its own record is stale until then.
   */
  function getPaneView(paneId: string): EditorViewState | undefined {
    return paneId === activePaneId.value ? state : getPane(paneId)
  }

  function getActivePane(): CanvasPaneState {
    return getPane(activePaneId.value) ?? initialPane
  }

  function setActivePane(paneId: string): boolean {
    if (paneId === activePaneId.value) return true
    const pane = getPane(paneId)
    if (!containsPane(splitTree.value, paneId) || !pane) return false
    const current = getPane(activePaneId.value)
    if (current) syncPaneFromState(current)
    syncStateFromPane(pane)
    activePaneId.value = paneId
    state.renderVersion++
    return true
  }

  function splitPane(paneId: string, direction: SplitDirection) {
    const source = getPane(paneId)
    if (!source || visiblePaneCount.value >= MAX_VISIBLE_CANVAS_PANES) return null
    if (paneId === activePaneId.value) syncPaneFromState(source)
    const pane = cloneCanvasPaneState(`pane-${nextPaneIndex++}`, source)
    splitTree.value = splitPaneNode(
      splitTree.value,
      paneId,
      pane.id,
      `split-${nextSplitIndex++}`,
      direction
    )
    panes.value.set(pane.id, pane)
    setActivePane(pane.id)
    triggerRef(panes)
    return pane
  }

  function closePane(paneId: string): boolean {
    if (visiblePaneCount.value <= 1 || !getPane(paneId)) return false
    const nextTree = closePaneNode(splitTree.value, paneId)
    if (!nextTree) return false
    panes.value.delete(paneId)
    splitTree.value = nextTree
    if (activePaneId.value === paneId) {
      const nextPaneId = leafPaneIds(nextTree)[0] ?? initialPane.id
      const nextPane = getPane(nextPaneId)
      if (nextPane) syncStateFromPane(nextPane)
      activePaneId.value = nextPaneId
      state.renderVersion++
    }
    triggerRef(panes)
    return true
  }

  function resizePane(paneId: string, width: number, height: number): void {
    const pane = getPane(paneId)
    if (!pane) return
    pane.viewportWidth = width
    pane.viewportHeight = height
  }

  /**
   * Moves what a pane shows by as many screen pixels, for when the layout moves its canvas. It is
   * not navigation, so no viewport event fires and following carries on, as on a page switch.
   */
  function shiftPane(paneId: string, dx: number, dy: number): void {
    const view = getPaneView(paneId)
    if (!view) return
    view.panX += dx
    view.panY += dy
    state.renderVersion++
  }

  function setSplitSizes(splitId: string, sizes: number[]): void {
    splitTree.value = updateSplitSizes(splitTree.value, splitId, sizes)
  }

  return {
    panes,
    activePaneId,
    splitTree,
    visiblePaneCount,
    getPane,
    getPaneRenderState,
    getPaneView,
    getActivePane,
    setActivePane,
    splitPane,
    closePane,
    resizePane,
    shiftPane,
    setSplitSizes,
    maxVisiblePanes: MAX_VISIBLE_CANVAS_PANES
  }
}

export type CanvasPaneRegistry = ReturnType<typeof createCanvasPaneRegistry>
