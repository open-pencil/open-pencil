import type { ComponentPropertyDefinition, SceneNode } from '@open-pencil/scene-graph'
import {
  applyComponentPropertyValue,
  componentPropertyDefinitions,
  findComponentPropertyTargets,
  recordAssignmentOverride,
  resolveComponentPropertyValue
} from '@open-pencil/scene-graph/components'

import { assertNodeEditable } from '#core/editor/capabilities'
import { recordEdit } from '#core/editor/history/edit'
import type { EditorContext } from '#core/editor/types'
import { textAutoResizeChanges } from '#core/layout/text/auto-resize'

function definitionsForInstance(
  ctx: Pick<EditorContext, 'graph'>,
  instance: SceneNode
): ComponentPropertyDefinition[] {
  return componentPropertyDefinitions(ctx.graph, instance)
}

function swapTargetId(ctx: Pick<EditorContext, 'graph'>, value: string): string | null {
  return resolveComponentPropertyValue(ctx.graph, value)?.id ?? null
}

/** Measures text a property gave new characters, when it sizes itself to them, as Figma does. */
export function measurePropertyText(
  ctx: Pick<EditorContext, 'graph'>,
  instanceId: string,
  definition: ComponentPropertyDefinition
): void {
  const instance = ctx.graph.getNode(instanceId)
  if (definition.type !== 'TEXT' || !instance) return
  for (const target of findComponentPropertyTargets(ctx.graph, instance, definition.id)) {
    if (target.field !== 'TEXT') continue
    const changes = textAutoResizeChanges(ctx.graph, target.node, { text: target.node.text })
    if (Object.keys(changes).length > 0) ctx.graph.updateNode(target.node.id, changes)
  }
}

function applyPropertyValue(
  ctx: Pick<EditorContext, 'graph'>,
  instanceId: string,
  definition: ComponentPropertyDefinition,
  value: string
): boolean {
  const result = applyComponentPropertyValue(ctx.graph, instanceId, definition, value)
  measurePropertyText(ctx, instanceId, definition)
  return definition.type !== 'INSTANCE_SWAP' || result !== null
}

export function reapplyInstanceComponentProperties(
  ctx: Pick<EditorContext, 'graph'>,
  instanceId: string
): void {
  const instance = ctx.graph.getNode(instanceId)
  if (instance?.type !== 'INSTANCE') return
  const definitions = new Map(
    definitionsForInstance(ctx, instance).map((definition) => [definition.id, definition])
  )
  for (const [propertyId, value] of Object.entries(instance.componentPropertyAssignments)) {
    const definition = definitions.get(propertyId)
    if (definition && definition.type !== 'VARIANT') {
      applyPropertyValue(ctx, instanceId, definition, value)
    }
  }
}

export function createComponentPropertyActions(
  ctx: EditorContext,
  switchVariant: (instanceId: string, propertyName: string, newValue: string) => void
) {
  function getInstanceComponentPropertyDefinitions(instanceId: string) {
    const instance = ctx.graph.getNode(instanceId)
    return instance?.type === 'INSTANCE' ? definitionsForInstance(ctx, instance) : []
  }

  function getInstanceComponentPropertyValue(
    instanceId: string,
    definition: ComponentPropertyDefinition
  ): string {
    const instance = ctx.graph.getNode(instanceId)
    if (instance?.type !== 'INSTANCE') return definition.defaultValue
    if (definition.type === 'VARIANT') {
      const component = instance.componentId ? ctx.graph.getNode(instance.componentId) : null
      return component?.componentPropertyValues[definition.name] ?? definition.defaultValue
    }
    const value = instance.componentPropertyAssignments[definition.id] ?? definition.defaultValue
    return definition.type === 'INSTANCE_SWAP' ? (swapTargetId(ctx, value) ?? value) : value
  }

  function setInstanceComponentProperty(instanceId: string, propertyId: string, value: string) {
    const instance = ctx.graph.getNode(instanceId)
    if (instance?.type !== 'INSTANCE') return
    assertNodeEditable(ctx.graph, instanceId)
    const definition = definitionsForInstance(ctx, instance).find((item) => item.id === propertyId)
    if (!definition) return
    if (definition.type === 'VARIANT') {
      switchVariant(instanceId, definition.name, value)
      return
    }

    recordEdit(ctx, { label: `Change ${definition.name}`, selection: 'keep' }, () => {
      if (!applyPropertyValue(ctx, instanceId, definition, value)) return
      recordAssignmentOverride(ctx.graph, instanceId, propertyId)
      ctx.runLayoutForNode(instanceId)
    })
    ctx.requestRender()
  }

  return {
    getInstanceComponentPropertyDefinitions,
    getInstanceComponentPropertyValue,
    reapplyInstanceComponentProperties: (instanceId: string) =>
      reapplyInstanceComponentProperties(ctx, instanceId),
    setInstanceComponentProperty
  }
}
