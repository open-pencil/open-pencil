import { OPEN_PENCIL_PLUGIN_DATA, withPluginData } from '@open-pencil/scene-graph/plugin-data'
import {
  cachedStatusWorkflow,
  shownStatusState,
  statusPlacement,
  type StatusState,
  type StatusWorkflow
} from '@open-pencil/scene-graph/statuses'

import { recordEdit } from './history/edit'
import type { EditorContext } from './types'

/** Statuses as the canvas and panels show them, and the commands that change them. */
export function createStatusActions(ctx: EditorContext) {
  function statusWorkflow(): StatusWorkflow {
    return cachedStatusWorkflow(ctx.graph)
  }

  /** The state `nodeId` shows, or null when it shows none. */
  function getShownStatus(nodeId: string): StatusState | null {
    const node = ctx.graph.getNode(nodeId)
    return node ? shownStatusState(ctx.graph, node) : null
  }

  /** Puts `statuses` on their layers as one undo step, labelled `label`. */
  function applyStatuses(label: string, statuses: ReadonlyMap<string, string | null>): void {
    recordEdit(ctx, { label, selection: 'keep' }, () => {
      for (const [id, status] of statuses) ctx.graph.updateNode(id, { status })
    })
    ctx.requestRender()
  }

  /**
   * Sets `stateId` on the layers of `nodeIds` that can show a status, or clears theirs with null,
   * in one undo step. Returns how many layers changed.
   */
  function setStatus(nodeIds: readonly string[], stateId: string | null): number {
    const statuses = new Map<string, string | null>()
    for (const id of nodeIds) {
      const node = ctx.graph.getNode(id)
      if (!node || node.status === stateId) continue
      if (stateId !== null && statusPlacement(ctx.graph, node) !== 'ok') continue
      if (stateId === null && !node.status) continue
      statuses.set(id, stateId)
    }
    if (statuses.size > 0)
      applyStatuses(stateId === null ? 'Remove status' : 'Set status', statuses)
    return statuses.size
  }

  /**
   * Replaces the document's statuses as one undo step. `moves` sends the layers in a state the
   * new workflow drops to another state, or clears theirs with null. Undo restores only the
   * workflow and those layers, so comments written meanwhile on the document node stay.
   */
  function setStatusWorkflow(
    next: StatusWorkflow,
    moves: Readonly<Record<string, string | null>> = {}
  ): void {
    const { statuses } = OPEN_PENCIL_PLUGIN_DATA
    const rootId = ctx.graph.rootId
    const moved = new Map<string, string | null>()
    for (const node of ctx.graph.getAllNodes()) {
      const target = node.status ? moves[node.status] : undefined
      if (target !== undefined) moved.set(node.id, target)
    }
    // Comments written meanwhile on the document node stay: undo never takes them back.
    recordEdit(ctx, { label: 'Edit statuses', selection: 'keep' }, () => {
      const root = ctx.graph.getNode(rootId)
      if (root) {
        ctx.graph.updateNode(rootId, {
          pluginData: withPluginData(root.pluginData, statuses, structuredClone(next))
        })
      }
      for (const [id, status] of moved) ctx.graph.updateNode(id, { status })
    })
    ctx.requestRender()
  }

  return {
    statusWorkflow,
    getShownStatus,
    setStatus,
    setStatusWorkflow
  }
}
