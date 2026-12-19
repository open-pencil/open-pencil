import * as v from 'valibot'

import {
  MAX_SAVED_LAYER_STATUSES,
  savedLayerStatusesSchema,
  type SavedLayerStatus
} from '@open-pencil/cloud/contract'
import { isFigPagePending } from '@open-pencil/core/io/formats/fig'
import type { SceneGraph } from '@open-pencil/scene-graph'
import { layersShowingStatus } from '@open-pencil/scene-graph/statuses'

/** The longest layer name Cloud keeps with a status, as `savedLayerStatusSchema` allows. */
const LAYER_NAME_MAX_LENGTH = 500

/** `name` cut to `max` code units without splitting a character in two. */
function cutName(name: string, max: number): string {
  return name.length > max ? name.slice(0, max).replace(/[\uD800-\uDBFF]$/, '') : name
}

/**
 * The layers with a status a save to Cloud reports, which the server compares with the previous
 * save's to tell webhooks which statuses changed. Undefined, which says nothing
 * about this save's statuses, when a page has not loaded yet, when more layers than Cloud takes
 * have one, or when an id is longer than Cloud keeps: a partial list would read as statuses
 * cleared.
 */
export function savedCloudStatuses(graph: SceneGraph): SavedLayerStatus[] | undefined {
  if (graph.getPages().some((page) => isFigPagePending(graph, page.id))) return undefined
  const layers = layersShowingStatus(graph)
  if (layers.length > MAX_SAVED_LAYER_STATUSES) return undefined
  const statuses = layers.map(({ node, state }) => ({
    id: node.id,
    name: cutName(node.name, LAYER_NAME_MAX_LENGTH),
    status: { id: state.id, name: state.name }
  }))
  const parsed = v.safeParse(savedLayerStatusesSchema, statuses)
  return parsed.success ? parsed.output : undefined
}
