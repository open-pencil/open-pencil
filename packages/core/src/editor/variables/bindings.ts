import { omit, pick, pickBy } from 'es-toolkit/object'

import type { SceneNode } from '@open-pencil/scene-graph'
import { copyFills, copyStrokes } from '@open-pencil/scene-graph/copy'
import { findInstanceAncestor } from '@open-pencil/scene-graph/instances'
import { cloneInstanceOverrideState } from '@open-pencil/scene-graph/instances/overrides'
import {
  variableBindingOwner,
  isNumericVariableBindingField,
  paintBindingTarget
} from '@open-pencil/scene-graph/variables'
import { errorMessage } from '@open-pencil/std/errors'

import type { EditorContext } from '#core/editor/types'
import { reconcileVariableLayouts } from '#core/layout/variables'

export function createVariableBindingActions(ctx: EditorContext) {
  /** A binding change reaches only the layer it is on and the layers inside it. */
  function refreshBindings(nodeId: string) {
    reconcileVariableLayouts(ctx.graph, { subtrees: [nodeId] })
    ctx.requestRender()
  }

  function changeBinding(nodeId: string, path: string, variableId?: string) {
    const node = ctx.graph.getNode(nodeId)
    if (!node || (variableId === undefined && !(path in node.boundVariables))) return
    const target = paintBindingTarget(path)
    // A binding change writes its own field and scale. Undo puts back just those, so later changes
    // to the layer's other bindings stay.
    const previousBindings = pick(node.boundVariables, [path])
    const previousScales = pick(node.variableBindingScales, [path])
    const heldBefore = new Set(
      Object.values(previousBindings).filter((id) => ctx.graph.variables.has(id))
    )
    // A variable deleted since keeps its binding gone; one the file never held keeps its binding.
    const restorable = (id: string) => ctx.graph.variables.has(id) || !heldBefore.has(id)
    const previousValue: Partial<SceneNode> = isNumericVariableBindingField(path)
      ? { [path]: node[path as keyof SceneNode] }
      : {}
    // Binding a paint gives it its variable's color, which undo takes back from that paint alone.
    const targetPaint = target ? node[target.list].at(target.index) : undefined
    const previousPaint =
      target && targetPaint
        ? { ...target, color: { ...targetPaint.color }, opacity: targetPaint.opacity }
        : null
    const owner = variableBindingOwner(ctx.graph, node)
    const nearest = findInstanceAncestor(ctx.graph, nodeId)
    const owners = new Map(
      [owner, ...(nearest ? [nearest] : [])].map(
        (item) => [item.id, cloneInstanceOverrideState(item.instanceOverrides)] as const
      )
    )
    const apply = () => {
      if (variableId === undefined) ctx.graph.unbindVariable(nodeId, path)
      else ctx.graph.bindVariable(nodeId, path, variableId)
      refreshBindings(nodeId)
    }
    apply()
    ctx.undo.push({
      label: variableId === undefined ? 'Unbind variable' : 'Bind variable',
      forward: () => {
        try {
          apply()
        } catch (error) {
          console.warn('Redo variable binding failed:', errorMessage(error))
        }
      },
      inverse: () => {
        for (const [id, state] of owners) {
          ctx.graph.updateNode(id, { instanceOverrides: cloneInstanceOverrideState(state) })
        }
        const current = ctx.graph.getNode(nodeId)
        if (!current) return
        const kept = pickBy(previousBindings, restorable)
        const boundVariables = { ...omit(current.boundVariables, [path]), ...kept }
        const variableBindingScales = {
          ...omit(current.variableBindingScales, [path]),
          ...pick(previousScales, Object.keys(kept))
        }
        const restored: Partial<SceneNode> = {
          ...previousValue,
          boundVariables,
          variableBindingScales
        }
        if (previousPaint && current[previousPaint.list].at(previousPaint.index)) {
          const { list, index, color, opacity } = previousPaint
          const paints = list === 'fills' ? copyFills(current.fills) : copyStrokes(current.strokes)
          Object.assign(paints[index], { color: { ...color }, opacity })
          Object.assign(restored, { [list]: paints })
        }
        ctx.graph.updateNode(nodeId, restored)
        refreshBindings(nodeId)
      }
    })
  }

  return {
    bindVariable: (nodeId: string, path: string, variableId: string) =>
      changeBinding(nodeId, path, variableId),
    unbindVariable: (nodeId: string, path: string) => changeBinding(nodeId, path)
  }
}
