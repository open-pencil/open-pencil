import type { SceneGraph, SceneNode } from '@open-pencil/scene-graph'
import {
  applyComponentPropertyValue,
  componentPropertyDefinitions,
  findComponentPropertyTargets,
  recordAssignmentOverride
} from '@open-pencil/scene-graph/components'

import { recordEdit } from '#core/editor/history/edit'
import type { EditorContext } from '#core/editor/types'

import { componentAuthoringContext, componentPropertySources } from './context'
import { componentPropertyTextChanges } from './values'

/**
 * Text typed into a layer a text property drives becomes the property's value, as in Figma:
 * the default when the layer is in the main component, the instance's value when it is in an
 * instance. The caller records the edit itself; this records the property change beside it.
 */
export function applyBoundTextEdit(ctx: EditorContext, nodeId: string, text: string): void {
  const node = ctx.graph.getNode(nodeId)
  const propertyId = node?.componentPropertyReferences.find(
    (reference) => reference.field === 'TEXT'
  )?.propertyId
  if (!node || !propertyId) return
  if (componentAuthoringContext(ctx.graph, nodeId)) setDefault(ctx, node, propertyId, text)
  else setInstanceValue(ctx, node, propertyId, text)
}

/** What showing `text` changes on each layer, resizing included. */
function layerTextChanges(graph: SceneGraph, layers: SceneNode[], text: string) {
  return layers.map((layer) => ({
    id: layer.id,
    changes: componentPropertyTextChanges(graph, layer, text)
  }))
}

function setDefault(ctx: EditorContext, node: SceneNode, propertyId: string, text: string) {
  const context = componentAuthoringContext(ctx.graph, node.id)
  const owner = context?.owners.find((item) =>
    item.componentPropertyDefinitions.some((definition) => definition.id === propertyId)
  )
  const definition = owner?.componentPropertyDefinitions.find((item) => item.id === propertyId)
  if (!owner || !definition || definition.defaultValue === text) return
  const definitions = owner.componentPropertyDefinitions.map((item) =>
    item.id === propertyId ? { ...item, defaultValue: text } : item
  )
  // Every other layer the property drives shows the same default, resized as an edit would be.
  const others = componentPropertySources(ctx.graph, owner.id, propertyId).flatMap((source) =>
    source.node.id !== node.id && source.node.type === 'TEXT' ? [source.node] : []
  )
  recordEdit(ctx, { label: 'Edit text', selection: 'keep' }, () => {
    ctx.graph.updateNode(owner.id, { componentPropertyDefinitions: definitions })
    for (const layer of layerTextChanges(ctx.graph, others, text)) {
      ctx.graph.updateNode(layer.id, layer.changes)
      ctx.runLayoutForNode(layer.id)
    }
  })
  ctx.requestRender()
}

function setInstanceValue(ctx: EditorContext, node: SceneNode, propertyId: string, text: string) {
  const instance = node.parentId
    ? ctx.graph.closest(
        node.parentId,
        (item) =>
          item.type === 'INSTANCE' &&
          componentPropertyDefinitions(ctx.graph, item).some(
            (definition) => definition.id === propertyId
          )
      )
    : undefined
  const definition = instance
    ? componentPropertyDefinitions(ctx.graph, instance).find((item) => item.id === propertyId)
    : undefined
  if (!instance || !definition) return
  // Other layers the property drives in this instance change and resize with it, and undo with it.
  const others = findComponentPropertyTargets(ctx.graph, instance, propertyId).flatMap((target) =>
    target.node.id !== node.id && target.node.type === 'TEXT' ? [target.node] : []
  )
  const changes = layerTextChanges(ctx.graph, others, text)
  recordEdit(ctx, { label: 'Edit text', selection: 'keep' }, () => {
    applyComponentPropertyValue(ctx.graph, instance.id, definition, text)
    recordAssignmentOverride(ctx.graph, instance.id, propertyId)
    for (const layer of changes) ctx.graph.updateNode(layer.id, layer.changes)
    ctx.runLayoutForNode(instance.id)
  })
  ctx.requestRender()
}
