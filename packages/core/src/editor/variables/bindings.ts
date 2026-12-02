import { omit, pick, pickBy } from 'es-toolkit/object'

import type { SceneNode } from '@open-pencil/scene-graph'
import { copyFills, copyStrokes } from '@open-pencil/scene-graph/copy'
import { layerOverrideValue, overrideTarget } from '@open-pencil/scene-graph/instances'
import {
  bindingOverrideField,
  cloneInstanceOverrideState,
  deleteInstanceOverride,
  getInstanceOverride,
  hasInstanceOverride,
  instanceOverridesAt,
  overriddenBindingField,
  setInstanceOverride
} from '@open-pencil/scene-graph/instances/overrides'
import type { InstanceOverrideField } from '@open-pencil/scene-graph/instances/overrides'
import {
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
    // The change claims this field's binding, and the layer's bindings as a whole, on the
    // outermost instance the layer sits in. Undo gives back those claims alone, so claims made
    // since stay.
    const claimTarget = overrideTarget(ctx.graph, node)
    const claimFields = [bindingOverrideField(path), 'boundVariables']
    const previousClaims = new Map<InstanceOverrideField, unknown>()
    if (claimTarget) {
      const state = claimTarget.owner.instanceOverrides
      for (const field of claimFields)
        if (hasInstanceOverride(state, claimTarget.path, field))
          previousClaims.set(field, getInstanceOverride(state, claimTarget.path, field))
    }
    const restoreClaims = () => {
      const owner = claimTarget && ctx.graph.getNode(claimTarget.owner.id)
      if (!claimTarget || !owner) return
      const { path: layerPath } = claimTarget
      const state = cloneInstanceOverrideState(owner.instanceOverrides)
      for (const field of claimFields) {
        if (previousClaims.has(field))
          setInstanceOverride(state, layerPath, field, previousClaims.get(field))
        else deleteInstanceOverride(state, layerPath, field)
      }
      // A claim on another binding made since needs the layer's claim beside it, with the
      // bindings the layer shows once its own are back.
      const fields = instanceOverridesAt(state, layerPath)
      const layer = ctx.graph.getNode(nodeId)
      if (layer && [...fields.keys()].some((field) => overriddenBindingField(field) !== null))
        setInstanceOverride(
          state,
          layerPath,
          'boundVariables',
          layerOverrideValue(layer, 'boundVariables')
        )
      ctx.graph.updateNode(owner.id, { instanceOverrides: state })
    }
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
        const current = ctx.graph.getNode(nodeId)
        if (!current) {
          restoreClaims()
          return
        }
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
        restoreClaims()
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
