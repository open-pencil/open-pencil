import type { SceneNode } from '@open-pencil/scene-graph'
import { detachCodeInstance } from '@open-pencil/scene-graph/code-components'
import { getAxisAlignedWorldBounds, getWorldMatrix } from '@open-pencil/scene-graph/coordinate'
import { canCreateInstance } from '@open-pencil/scene-graph/instances'
import Matrix from '@open-pencil/scene-graph/matrix'
import type { Vector } from '@open-pencil/scene-graph/primitives'

import { prepareSlotEdits } from '#core/editor/components/slots'
import { recordEdit } from '#core/editor/history/edit'
import type { EditorContext } from '#core/editor/types'

type DefaultInstancePlacement = {
  local: Vector
  world: Vector
}

function defaultInstancePlacement(
  ctx: EditorContext,
  component: SceneNode,
  parentId: string
): DefaultInstancePlacement {
  const bounds = getAxisAlignedWorldBounds(component, ctx.graph)
  const world = { x: bounds.x + bounds.width + 40, y: bounds.y }
  const parent = ctx.graph.getNode(parentId)
  if (!parent) return { local: world, world }
  const inverse = Matrix.invert(getWorldMatrix(parent, ctx.graph))
  return { local: inverse ? Matrix.mapPoint(inverse, world) : world, world }
}

function alignInstanceWorldBounds(
  ctx: EditorContext,
  instance: SceneNode,
  parentId: string,
  target: Vector
): void {
  const bounds = getAxisAlignedWorldBounds(instance, ctx.graph)
  const worldDelta = { x: target.x - bounds.x, y: target.y - bounds.y }
  const parent = ctx.graph.getNode(parentId)
  const inverse = parent ? Matrix.invert(getWorldMatrix(parent, ctx.graph)) : null
  if (!inverse) {
    ctx.graph.updateNode(instance.id, {
      x: instance.x + worldDelta.x,
      y: instance.y + worldDelta.y
    })
    return
  }
  const origin = Matrix.mapPoint(inverse, { x: 0, y: 0 })
  const delta = Matrix.mapPoint(inverse, worldDelta)
  ctx.graph.updateNode(instance.id, {
    x: instance.x + delta.x - origin.x,
    y: instance.y + delta.y - origin.y
  })
}

export function createComponentInstanceActions(ctx: EditorContext) {
  function createInstance(
    componentId: string,
    x?: number,
    y?: number,
    parentId = ctx.state.currentPageId
  ) {
    const component = ctx.graph.getNode(componentId)
    if (component?.type !== 'COMPONENT') return null
    if (!canCreateInstance(ctx.graph, componentId, parentId)) return null
    if (!prepareSlotEdits(ctx, [parentId])) return null

    return recordEdit(ctx, { label: 'Create instance', selection: 'restore' }, () => {
      const defaultPlacement = defaultInstancePlacement(ctx, component, parentId)
      const instance = ctx.graph.createInstance(componentId, parentId, {
        x: x ?? defaultPlacement.local.x,
        y: y ?? defaultPlacement.local.y
      })
      if (!instance) return null
      if (x === undefined && y === undefined) {
        alignInstanceWorldBounds(ctx, instance, parentId, defaultPlacement.world)
      }
      ctx.setSelectedIds(new Set([instance.id]))
      return instance.id
    })
  }

  /** Place an instance of a component; claiming a slot it lands in is part of the same undo step. */
  function createInstanceFromComponent(
    componentId: string,
    x?: number,
    y?: number,
    parentId = ctx.state.currentPageId
  ) {
    return ctx.undo.runBatch('Create instance', () => createInstance(componentId, x, y, parentId))
  }

  function detachInstance(selectedNode: SceneNode | undefined) {
    if (selectedNode?.type !== 'INSTANCE' && selectedNode?.type !== 'COMPONENT_RENDER') return

    // Detaching gives the layers inside ids of their own, and detaching a nested instance
    // detaches the instances around it first, so the frame can take a new id: undo selects what
    // was selected, and redo the frame.
    recordEdit(ctx, { label: 'Detach instance', selection: 'restore' }, () => {
      // A code instance keeps the layers its component rendered, as a plain frame with its id.
      if (selectedNode.type === 'COMPONENT_RENDER') {
        detachCodeInstance(ctx.graph, selectedNode.id)
        ctx.setSelectedIds(new Set([selectedNode.id]))
        return
      }
      const frame = ctx.graph.detachInstance(selectedNode.id)
      ctx.setSelectedIds(new Set([frame?.id ?? selectedNode.id]))
    })
    ctx.requestRender()
  }

  return { createInstanceFromComponent, detachInstance }
}
