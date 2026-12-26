import type { SceneNode } from '@open-pencil/scene-graph'

import { createComponentAuthoringActions } from './components/authoring'
import { createBehaviourActions } from './components/behaviours'
import { becomesComponent, componentWrapProps } from './components/create'
import { createComponentFocusActions } from './components/focus'
import { createComponentInstanceActions } from './components/instances'
import { createComponentPropertyActions } from './components/properties'
import { createSlotActions } from './components/slots'
import { createSlotAuthoringActions } from './components/slots/authoring'
import { createVariantActions } from './components/variants'
import { applyVariantProperties, variantSetProps } from './components/variants/set'
import { recordEdit } from './history/edit'
import { canBecomeMainComponents } from './structure/container-wrap'
import type { EditorContext } from './types'

export function createComponentActions(ctx: EditorContext) {
  function canCreateComponentFrom(selectedNodes: readonly SceneNode[]): boolean {
    return selectedNodes.length > 0 && canBecomeMainComponents(ctx.graph, selectedNodes)
  }

  function createComponentFromSelection(
    selectedNodes: SceneNode[],
    wrapSelectionInContainer: (
      type: 'GROUP' | 'FRAME' | 'COMPONENT' | 'COMPONENT_SET',
      nodes: SceneNode[],
      extra?: Partial<SceneNode>
    ) => string | null
  ) {
    if (!canCreateComponentFrom(selectedNodes)) return

    if (selectedNodes.length === 1) {
      const node = selectedNodes[0]

      if (node.type === 'COMPONENT') return

      if (becomesComponent(node)) {
        recordEdit(ctx, { label: 'Create component', selection: 'restore' }, () => {
          ctx.graph.updateNode(node.id, { type: 'COMPONENT' })
          ctx.setSelectedIds(new Set([node.id]))
        })
        return
      }
    }

    wrapSelectionInContainer('COMPONENT', selectedNodes, componentWrapProps(selectedNodes))
  }

  function createComponentSetFromComponents(
    selectedNodes: SceneNode[],
    wrapSelectionInContainer: (
      type: 'GROUP' | 'FRAME' | 'COMPONENT' | 'COMPONENT_SET',
      nodes: SceneNode[],
      extra?: Partial<SceneNode>
    ) => string | null
  ) {
    if (selectedNodes.length < 2) return
    if (!selectedNodes.every((n) => n.type === 'COMPONENT')) return
    const parentId = selectedNodes[0].parentId ?? ctx.state.currentPageId
    const containerId = wrapSelectionInContainer(
      'COMPONENT_SET',
      selectedNodes,
      variantSetProps(ctx.graph, selectedNodes, parentId, 'canvas')
    )
    if (!containerId) return
    applyVariantProperties(ctx.graph, selectedNodes, containerId)
  }

  const focusActions = createComponentFocusActions(ctx)
  const instanceActions = createComponentInstanceActions(ctx)
  const variantActions = createVariantActions(ctx)
  const componentPropertyActions = createComponentPropertyActions(
    ctx,
    variantActions.switchInstanceVariant
  )

  return {
    canCreateComponentFrom,
    createComponentFromSelection,
    createComponentSetFromComponents,
    ...instanceActions,
    ...focusActions,
    ...variantActions,
    ...componentPropertyActions,
    ...createSlotActions(ctx),
    ...createComponentAuthoringActions(ctx),
    ...createSlotAuthoringActions(ctx),
    ...createBehaviourActions(ctx, variantActions)
  }
}
