import { isEqual } from 'es-toolkit/predicate'

import type { SceneNode } from '@open-pencil/scene-graph'
import {
  applyComponentPropertyValue,
  componentPropertyDefinitions,
  findComponentPropertyTargets,
  recordAssignmentOverride
} from '@open-pencil/scene-graph/components'
import { overrideTarget } from '@open-pencil/scene-graph/instances'
import { cloneInstanceOverrideState } from '@open-pencil/scene-graph/instances/overrides'

import { recordEdit } from '#core/editor/history/edit'
import { refitGroupsAroundLayers } from '#core/editor/structure/group/bounds'
import type { EditorContext } from '#core/editor/types'

/** Whether a boolean property drives the layer's visibility. */
export function bindsVisibility(node: SceneNode): boolean {
  return node.componentPropertyReferences.some((reference) => reference.field === 'VISIBLE')
}

/**
 * Showing or hiding a layer of an instance that a boolean property drives sets the property, as
 * in Figma: the instance that defines it takes the value, and every layer it drives follows. A
 * bare visibility override would not reach Figma, which shows such layers by the property. The
 * caller records the edit itself; this records the property change beside it. Returns whether a
 * property drives the layer, and so took the value.
 */
export function applyBoundVisibilityEdit(
  ctx: EditorContext,
  nodeId: string,
  visible: boolean
): boolean {
  const node = ctx.graph.getNode(nodeId)
  const propertyId = node?.componentPropertyReferences.find(
    (reference) => reference.field === 'VISIBLE'
  )?.propertyId
  if (!node?.parentId || !propertyId) return false
  const instance = ctx.graph.closest(
    node.parentId,
    (item) =>
      item.type === 'INSTANCE' &&
      componentPropertyDefinitions(ctx.graph, item).some(
        (definition) => definition.id === propertyId
      )
  )
  const definition = instance
    ? componentPropertyDefinitions(ctx.graph, instance).find((item) => item.id === propertyId)
    : undefined
  if (!instance || definition?.type !== 'BOOLEAN') return false
  const layers = findComponentPropertyTargets(ctx.graph, instance, propertyId).flatMap((target) =>
    target.field === 'VISIBLE' ? [target.node.id] : []
  )
  // A copy of a nested instance records its overrides on the outermost instance it sits in.
  const target = overrideTarget(ctx.graph, instance)
  const owner = target && target.path.length > 0 ? target.owner : undefined
  const snapshot = () => ({
    componentPropertyAssignments: { ...instance.componentPropertyAssignments },
    instanceOverrides: cloneInstanceOverrideState(instance.instanceOverrides),
    ownerOverrides: owner && cloneInstanceOverrideState(owner.instanceOverrides),
    layers: layers.map((id) => [id, ctx.graph.getNode(id)?.visible ?? true] as const)
  })
  recordEdit(ctx, { label: visible ? 'Show layer' : 'Hide layer', selection: 'keep' }, () => {
    const before = snapshot()
    applyComponentPropertyValue(ctx.graph, instance.id, definition, String(visible))
    // The property already had the value, as when another layer it drives was just shown.
    if (isEqual(before, snapshot())) return
    recordAssignmentOverride(ctx.graph, instance.id, propertyId)
    refitGroupsAroundLayers(ctx, layers)
    ctx.runLayoutForNode(instance.id)
  })
  ctx.requestRender()
  return true
}
