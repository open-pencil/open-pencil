import { compact, isEqual, keyBy, omit, pull } from 'es-toolkit'

import type { ConnectorEndpoint, SceneGraph, SceneNode } from '@open-pencil/scene-graph'
import { isInstanceLayerId } from '@open-pencil/scene-graph/instances'
import { createDefaultNode } from '@open-pencil/scene-graph/node-defaults'

import type { StoredLayer } from './document-change'

const FIELDS_DETACHING_CHANGES: ReadonlySet<string> = new Set<keyof SceneNode>([
  'id',
  'parentId',
  'childIds',
  'source',
  'instanceOverrides'
])

const MEASURED_FIELDS: ReadonlySet<string> = new Set<keyof SceneNode>([
  'textPicture',
  'derivedTextGlyphs',
  'derivedTextHeight',
  'derivedLayout'
])

function withoutTarget(end: ConnectorEndpoint | null) {
  return end && omit(end, ['nodeId'])
}

function isAsPlaced(live: SceneNode, placed: SceneNode): boolean {
  return (Object.keys(placed) as (keyof SceneNode)[]).every((field) => {
    if (FIELDS_DETACHING_CHANGES.has(field) || MEASURED_FIELDS.has(field)) {
      return true
    }
    if (field === 'connectorStart' || field === 'connectorEnd') {
      return isEqual(withoutTarget(live[field]), withoutTarget(placed[field]))
    }
    return isEqual(live[field], placed[field])
  })
}

type Pair = [live: SceneNode, placed: SceneNode]

function pairUp(
  live: readonly SceneNode[],
  placed: readonly SceneNode[],
  isSame: (...pair: Pair) => boolean
): Pair[] {
  const unpaired = [...placed]
  return live.flatMap((layer): Pair[] => {
    const match = unpaired.find((candidate) => isSame(layer, candidate))
    pull(unpaired, compact([match]))
    return match ? [[layer, match]] : []
  })
}

/**
 * The layers inside made instances detached since that came from the instance. Detaching gives them
 * new ids, which the other people's steps do not know, so each is found by being as it was made, one
 * for one: first those with all they hold, then those around changed contents. A nested instance is
 * found by what it shows, as detaching gives it overrides of its own. A layer without a match is
 * someone else's, or changed since, and stays in the document.
 */
export function contentsOfDetached(
  graph: SceneGraph,
  removed: readonly StoredLayer[]
): SceneNode[] {
  const detached = removed.filter(
    ({ id, type }) => type === 'INSTANCE' && graph.getNode(id)?.type === 'FRAME'
  )
  if (detached.length === 0) {
    return []
  }
  const placedById = keyBy(
    removed.map((layer) => createDefaultNode(() => layer.id, layer.type, layer)),
    ({ id }) => id
  )
  const placedIn = ({ childIds }: StoredLayer) => compact(childIds.map((id) => placedById[id]))
  const isWhole = (...[live, placed]: Pair): boolean => {
    const inside = placedIn(placed)
    const children = graph.getChildren(live.id)
    return (
      isAsPlaced(live, placed) &&
      children.length === inside.length &&
      children.every((child, index) => isWhole(child, inside[index]))
    )
  }
  const isOpened = (...[live, placed]: Pair) => live.type !== 'INSTANCE' && isAsPlaced(live, placed)

  const cameFrom = (liveParentId: string, placedParent: StoredLayer): SceneNode[] => {
    const renamed = graph.getChildren(liveParentId).filter(({ id }) => !(id in placedById))
    const copies = placedIn(placedParent).filter(
      ({ id }) => isInstanceLayerId(id) && !graph.getNode(id)
    )
    const whole = pairUp(renamed, copies, isWhole)
    const taken = new Set(whole.flat())
    const isLeft = (layer: SceneNode) => !taken.has(layer)
    const opened = pairUp(renamed.filter(isLeft), copies.filter(isLeft), isOpened)
    return [
      ...whole.flatMap(([live]) => [live, ...graph.flattenTree(live.id).map(({ node }) => node)]),
      ...opened.flatMap(([live, placed]) => [live, ...cameFrom(live.id, placed)])
    ]
  }
  return detached.flatMap((instance) => cameFrom(instance.id, instance))
}
