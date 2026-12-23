import { getParentWorldMatrix } from '../coordinate'
import type { SceneGraph } from '../graph'
import { copyLayerId, parseInstanceLayerId } from '../instances/layer-ids'
import Matrix from '../matrix'
import type { Vector } from '../primitives'
import type { ConnectorEndpoint, SceneNode } from '../types'

export const CONNECTOR_END_FIELDS = ['connectorStart', 'connectorEnd'] as const

type ConnectorEnds = Pick<SceneNode, (typeof CONNECTOR_END_FIELDS)[number]>

/**
 * The layer a connector's end follows, or null for a free end. A connector inside an instance
 * keeps its component's ends, so it follows the copy of their layer in the innermost instance
 * around it that shows one, and the layer itself when that is outside the component. The id may
 * name a layer that is gone.
 */
export function connectorEndId(
  graph: SceneGraph,
  connector: Pick<SceneNode, 'id'>,
  endpoint: ConnectorEndpoint | null
): string | null {
  const named = endpoint?.nodeId ?? null
  const address = named === null ? null : parseInstanceLayerId(connector.id)
  if (named === null || !address) return named
  for (let depth = address.path.length - 1; depth >= 0; depth--) {
    const scope = { owner: address.owner, prefix: address.path.slice(0, depth) }
    const copy = copyLayerId(graph, scope, { id: named })
    if (graph.getNode(copy)) return copy
  }
  return named
}

/** The layers a connector's start and end follow, as `connectorEndId` finds each. */
export function connectorEndIds(
  graph: SceneGraph,
  connector: Pick<SceneNode, 'id'> & ConnectorEnds
): [start: string | null, end: string | null] {
  return [
    connectorEndId(graph, connector, connector.connectorStart),
    connectorEndId(graph, connector, connector.connectorEnd)
  ]
}

/** A connector's ends with its free ones moved by `move`, as their points are in its parent's axes. */
export function movedFreeEnds(
  { connectorStart, connectorEnd }: ConnectorEnds,
  move: (point: Vector) => Vector
): ConnectorEnds {
  const moved = (end: ConnectorEndpoint | null) =>
    end?.nodeId === null ? { ...end, position: move(end.position) } : end
  return { connectorStart: moved(connectorStart), connectorEnd: moved(connectorEnd) }
}

/** A connector's ends for a move from one parent to another that keeps them where they are drawn. */
export function reparentedEnds(
  graph: SceneGraph,
  connector: ConnectorEnds,
  from: SceneNode | undefined,
  to: SceneNode
): ConnectorEnds {
  const toParent = Matrix.invert(getParentWorldMatrix(to, graph))
  if (!toParent) return connector
  const change = Matrix.multiply(toParent, getParentWorldMatrix(from, graph))
  return movedFreeEnds(connector, (point) => Matrix.mapPoint(change, point))
}
