import { compact } from 'es-toolkit/array'

import { fitEnclosingGroups, liesInBoolean } from '@open-pencil/scene-graph/group-bounds'

import { recordEdit } from '#core/editor/history/edit'
import type { EditorContext } from '#core/editor/types'

/**
 * Refits the groups and booleans around these parents after their layers moved, came, or went, as
 * one undo step; a group left empty goes away. An auto layout around a group that changed lays out
 * again, so the layers beside it make room. The fit itself is shared with the plugin API; see
 * `fitEnclosingGroups` in Scene Graph.
 */
export function fitEnclosingGroupsWithUndo(ctx: EditorContext, parentIds: Iterable<string>) {
  recordEdit(ctx, { label: 'Fit groups', selection: 'keep' }, () => {
    const fit = fitEnclosingGroups(ctx.graph, parentIds)
    if (!fit) return
    ctx.runLayoutForParents(
      compact([
        ...[...fit.before.keys()].map((id) => ctx.graph.getNode(id)?.parentId),
        ...fit.removed.map(({ node }) => node.parentId)
      ])
    )
  })
}

/**
 * Refits these containers themselves and the groups around them: a boolean operation whose
 * operation changed takes the box of its new result, as it does when an operand moves.
 */
export function refitContainers(ctx: EditorContext, ids: Iterable<string>) {
  fitEnclosingGroups(ctx.graph, ids)
}

/**
 * Refits the groups around layers that were shown or hidden, since a group spans only the layers
 * it shows. The fit follows from what the layers show, so an edit that replays on undo and redo
 * refits again and needs no undo step of its own.
 */
export function refitGroupsAroundLayers(ctx: EditorContext, layerIds: Iterable<string>) {
  const parentIds = compact([...layerIds].map((id) => ctx.graph.getNode(id)?.parentId))
  fitEnclosingGroups(ctx.graph, parentIds)
}

/**
 * Refits the booleans that edited layers lie in, and the groups around them, to their results:
 * any change to an operand can change what a boolean makes. Run inside the edit's recorded step,
 * so undo puts the boxes back with the layers.
 */
export function refitBooleansAroundLayers(ctx: EditorContext, layerIds: Iterable<string>) {
  const layers = compact([...layerIds].map((id) => ctx.graph.getNode(id)))
  const inBooleans = layers.filter((layer) => liesInBoolean(ctx.graph, layer))
  if (inBooleans.length > 0)
    refitGroupsAroundLayers(
      ctx,
      inBooleans.map(({ id }) => id)
    )
}
