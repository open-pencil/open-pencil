import { compact } from 'es-toolkit/array'

import {
  fitBooleansAroundLayers,
  fitEnclosingGroups,
  type GroupFit
} from '@open-pencil/scene-graph/group-bounds'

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
    layOutAroundFit(ctx, fitEnclosingGroups(ctx.graph, parentIds))
  })
}

/** Lays out again the auto layouts around what a fit changed, so the layers beside it make room. */
function layOutAroundFit(ctx: EditorContext, fit: GroupFit | null) {
  if (!fit) return
  ctx.runLayoutForParents(
    compact([
      ...[...fit.before.keys()].map((id) => ctx.graph.getNode(id)?.parentId),
      ...fit.removed.map(({ node }) => node.parentId)
    ])
  )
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
 * Refits the booleans that edited layers lie in, and the groups around them, to their results
 * (`fitBooleansAroundLayers` in Scene Graph), then lays out the auto layouts around them again.
 * Run inside the edit's recorded step, so undo puts the boxes back with the layers.
 */
export function refitBooleansAroundLayers(ctx: EditorContext, layerIds: Iterable<string>) {
  layOutAroundFit(ctx, fitBooleansAroundLayers(ctx.graph, layerIds))
}
