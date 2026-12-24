import { getParentWorldMatrix } from '../coordinate'
import type { SceneGraph } from '../graph'
import { copyLayerId, parseInstanceLayerId } from '../instances/layer-ids'
import Matrix from '../matrix'
import type { Vector } from '../primitives'
import type { ConnectorEndpoint, SceneNode } from '../types'

export const CONNECTOR_END_FIELDS = ['connectorStart', 'connectorEnd'] as const

const scaledPoint = ({ x, y }: Vector, scale: number): Vector => ({ x: x * scale, y: y * scale })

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

/** `endpoint` on `nodeId`, a copy of the layer it names: a pinned end keeps its point, at the copy's scale. */
export function endOnCopy<End extends ConnectorEndpoint>(
  graph: SceneGraph,
  endpoint: End,
  nodeId: string,
  copiedScale = (endpoint.nodeId && graph.getNode(endpoint.nodeId)?.componentScale) || 1
): End {
  const scale = (graph.getNode(nodeId)?.componentScale ?? 1) / copiedScale
  return { ...endpoint, nodeId, position: scaledPoint(endpoint.position, scale) }
}

/**
 * A connector's end on the layer it follows, as `connectorEndId` finds it. An end pinned to a
 * point of a component's layer is pinned to that point of the copy, at the copy's scale.
 */
export function resolvedEnd<End extends ConnectorEndpoint | null>(
  graph: SceneGraph,
  connector: Pick<SceneNode, 'id'>,
  endpoint: End
): End {
  const nodeId = connectorEndId(graph, connector, endpoint)
  if (!endpoint?.nodeId || nodeId === null || nodeId === endpoint.nodeId) return endpoint
  return endOnCopy(graph, endpoint, nodeId)
}

/** Both of a connector's ends as `resolvedEnd` finds them, for a copy that becomes its own layer. */
export function resolvedEnds(
  graph: SceneGraph,
  connector: Pick<SceneNode, 'id'> & ConnectorEnds
): ConnectorEnds {
  return {
    connectorStart: resolvedEnd(graph, connector, connector.connectorStart),
    connectorEnd: resolvedEnd(graph, connector, connector.connectorEnd)
  }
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

/**
 * A connector's ends as it scales by `scale` with the layers `scales` has: its free ends, which
 * are in its parent's axes, and ends pinned to a point of one of those layers. A copy keeps the
 * ends its component has.
 */
export function rescaledEnds(
  connector: Pick<SceneNode, 'id'> & ConnectorEnds,
  scale: number,
  scales: { has(id: string): boolean }
): ConnectorEnds {
  const copy = parseInstanceLayerId(connector.id) !== null
  const rescaled = (end: ConnectorEndpoint | null) => {
    if (!end || (end.nodeId !== null && (copy || !scales.has(end.nodeId)))) return end
    return { ...end, position: scaledPoint(end.position, scale) }
  }
  return {
    connectorStart: rescaled(connector.connectorStart),
    connectorEnd: rescaled(connector.connectorEnd)
  }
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
