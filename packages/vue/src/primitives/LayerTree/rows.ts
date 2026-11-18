import { computed, onScopeDispose, reactive, ref, watch } from 'vue'

import { canvasRootId } from '@open-pencil/core'
import type { Editor } from '@open-pencil/core'
import type { SceneNode } from '@open-pencil/scene-graph'

import { LAYER_OUTLINE_FIELDS } from '#vue/primitives/LayerTree/context'
import type { LayerNode } from '#vue/primitives/LayerTree/context'
import {
  createLayerTreeModel,
  listsChildren,
  patchLayerNode,
  visibleLayerRows
} from '#vue/primitives/LayerTree/model'
import type { LazyLayerTreeModel } from '#vue/primitives/LayerTree/model'

const PATCHABLE_NODE_KEYS = new Set<keyof SceneNode>([
  'name',
  'type',
  'layoutMode',
  'visible',
  'locked',
  'variableModes',
  'isMask',
  'fills',
  'strokes',
  ...LAYER_OUTLINE_FIELDS
])

export function useLayerTreeRows(editor: Editor) {
  const canvasRoot = () => canvasRootId(editor.graph, editor.state)
  let model: LazyLayerTreeModel = createLayerTreeModel(editor.graph, canvasRoot())
  const items = ref<LayerNode[]>(model.items)
  const expanded = ref<string[]>([])
  const treeVersion = ref(0)
  const hasChildren = (node: LayerNode) => model.hasChildren(node)
  const visibleRows = computed(() =>
    visibleLayerRows(items.value, new Set(expanded.value), hasChildren)
  )

  let rebuildPending = false
  let rebuildToken = 0

  function buildExpandedRows(ids: readonly string[]) {
    const expandedIds = new Set(ids)
    model.buildExpanded((id) => expandedIds.has(id))
  }

  function isUnderCanvasRoot(id: string) {
    const root = canvasRoot()
    let node = editor.graph.getNode(id)
    while (node?.parentId) {
      if (node.parentId === root) {
        return true
      }
      node = editor.graph.getNode(node.parentId)
    }
    return false
  }

  function rebuildTree() {
    rebuildPending = false
    rebuildToken++
    model = createLayerTreeModel(editor.graph, canvasRoot())
    items.value = model.items
    expanded.value = expanded.value.filter(isUnderCanvasRoot)
    treeVersion.value++
  }

  function scheduleTreeRebuild() {
    if (rebuildPending) {
      return
    }
    rebuildPending = true
    const token = ++rebuildToken
    queueMicrotask(() => {
      if (!rebuildPending || token !== rebuildToken) {
        return
      }
      rebuildTree()
    })
  }

  function holdsRows(id: string | null | undefined) {
    return !!id && (id === canvasRoot() || model.byId.has(id))
  }

  function togglesChildren(row: LayerNode) {
    const node = editor.graph.getNode(row.id)
    return !!node && listsChildren(editor.graph, node) !== model.hasChildren(row)
  }

  function changesListedChildren(id: string | null | undefined) {
    if (!id) {
      return false
    }
    if (id === canvasRoot()) {
      return true
    }
    const row = model.byId.get(id)
    return !!row && (!!row.children || togglesChildren(row))
  }

  function hasBuiltRows(id: string) {
    return !!model.byId.get(id)?.children?.length
  }

  function onNodeCreated(node: SceneNode) {
    const parent = node.parentId ? model.byId.get(node.parentId) : undefined
    const joinsUnbuiltRows = !!parent && !parent.children && model.hasChildren(parent)
    if (holdsRows(node.parentId) && !joinsUnbuiltRows) {
      scheduleTreeRebuild()
    }
  }

  function onNodeDeleted(id: string, parentId: string | null | undefined) {
    if (model.byId.has(id) || changesListedChildren(parentId)) {
      scheduleTreeRebuild()
    }
  }

  function onNodeReparented(_id: string, oldParentId: string | null, newParentId: string) {
    if (changesListedChildren(oldParentId) || changesListedChildren(newParentId)) {
      scheduleTreeRebuild()
    }
  }

  function onNodeReordered(
    _id: string,
    parentId: string,
    _index: number,
    previousParentId?: string | null
  ) {
    if (changesListedChildren(parentId) || changesListedChildren(previousParentId)) {
      scheduleTreeRebuild()
    }
  }

  function patchRowInPlace(id: string) {
    const plainRow = model.byId.get(id)
    const source = editor.graph.getNode(id)
    if (plainRow && source) {
      patchLayerNode(reactive(plainRow), source)
    }
  }

  function patchTreeNode(id: string, changes: Partial<SceneNode>) {
    const flipsRowOrder = 'layoutMode' in changes && hasBuiltRows(id)
    const restructures = 'childIds' in changes && changesListedChildren(id)
    const movesListedRow =
      'parentId' in changes && (model.byId.has(id) || holdsRows(changes.parentId))
    if (movesListedRow || restructures || flipsRowOrder) {
      scheduleTreeRebuild()
      return
    }
    if ((Object.keys(changes) as (keyof SceneNode)[]).some((key) => PATCHABLE_NODE_KEYS.has(key))) {
      patchRowInPlace(id)
    }
  }

  function expandNode(id: string) {
    if (!expanded.value.includes(id)) {
      expanded.value = [...expanded.value, id]
    }
  }

  function collapseNode(id: string) {
    expanded.value = expanded.value.filter((expandedId) => expandedId !== id)
  }

  function expandSelectionAncestors(ids: readonly string[]) {
    const next = new Set(expanded.value)
    const root = canvasRootId(editor.graph, editor.state)
    for (const id of ids) {
      let node = editor.graph.getNode(id)
      while (node?.parentId && node.id !== root && node.parentId !== root) {
        next.add(node.parentId)
        node = editor.graph.getNode(node.parentId)
      }
    }
    if (next.size !== expanded.value.length) {
      expanded.value = [...next]
    }
  }

  function childrenOf(node: LayerNode): LayerNode[] | undefined {
    if (node.children) {
      return node.children
    }
    return model.hasChildren(node) ? [] : undefined
  }

  watch(expanded, buildExpandedRows, { flush: 'sync' })
  watch(() => editor.state.focusedSlideId, scheduleTreeRebuild)

  const unsubscribe = [
    editor.onEditorEvent('graph:replaced', rebuildTree),
    editor.onEditorEvent('page:changed', rebuildTree),
    editor.onEditorEvent('node:created', onNodeCreated),
    editor.onEditorEvent('node:deleted', onNodeDeleted),
    editor.onEditorEvent('node:reparented', onNodeReparented),
    editor.onEditorEvent('node:reordered', onNodeReordered),
    editor.onEditorEvent('node:updated', patchTreeNode)
  ]

  onScopeDispose(() => {
    for (const stop of unsubscribe) {
      stop()
    }
  })

  return {
    items,
    expanded,
    treeVersion,
    visibleRows,
    childrenOf,
    expandNode,
    collapseNode,
    expandSelectionAncestors
  }
}
