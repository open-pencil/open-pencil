import { pick } from 'es-toolkit/object'

import { cloneNodeProps } from '../copy'
import type { SceneGraph } from '../graph'
import type { SceneNode } from '../types'
import { hasLayerOverride } from './addressing'
import { copyScopeOf, createCopies } from './build'
import { sourceInTargetCoordinates } from './coordinates'

/**
 * Completes `copy`, a generated frame's copy that was made from a record, as a copy made here is:
 * it takes the sublayers of the frame it copies, named within `instance`, and those of `fields`
 * its instance does not override.
 */
export function completeGeneratedCopy(
  graph: SceneGraph,
  instance: SceneNode,
  source: SceneNode,
  copy: SceneNode,
  fields: ReadonlyArray<keyof SceneNode>
): void {
  const context = copyScopeOf(graph, instance)
  if (!context) return
  const shown = cloneNodeProps(sourceInTargetCoordinates(source, copy.componentScale), source.id)
  const followed = fields.filter((field) => !hasLayerOverride(graph, copy, field))
  graph.updateNode(copy.id, pick(shown, followed))
  createCopies(graph, context, source, copy)
}
