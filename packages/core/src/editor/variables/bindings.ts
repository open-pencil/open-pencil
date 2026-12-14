import { adjustLayerForNewBinding } from '@open-pencil/scene-graph/variables'

import { recordEdit } from '#core/editor/history/edit'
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
    // The step records the binding, its scale, the value and paint it gives the layer, and the
    // claims it makes on the instances around the layer, as they were and as it left them.
    const label = variableId === undefined ? 'Unbind variable' : 'Bind variable'
    recordEdit(ctx, { label, selection: 'keep' }, () => {
      if (variableId === undefined) {
        ctx.graph.unbindVariable(nodeId, path)
      } else {
        ctx.graph.bindVariable(nodeId, path, variableId)
        adjustLayerForNewBinding(ctx.graph, nodeId, path)
      }
      refreshBindings(nodeId)
    })
  }

  return {
    bindVariable: (nodeId: string, path: string, variableId: string) =>
      changeBinding(nodeId, path, variableId),
    unbindVariable: (nodeId: string, path: string) => changeBinding(nodeId, path)
  }
}
