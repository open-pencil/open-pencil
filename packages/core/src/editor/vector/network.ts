import type { VectorNetwork } from '@open-pencil/scene-graph'
import { copyVectorRegion } from '@open-pencil/scene-graph/copy'

import type { EditorContext } from '#core/editor/types'
import { nearestPointOnNetwork, removeVertex, splitSegmentAt } from '#core/vector'

import type { VectorEditHistory } from './history'
import { editsHandlesOnly } from './limits'
import type { NodeEditState } from './types'

export function setNodeEditNetwork(es: NodeEditState, network: VectorNetwork) {
  es.vertices = network.vertices.map((v) => ({ ...v }))
  es.segments = network.segments.map((s) => ({
    ...s,
    tangentStart: { ...s.tangentStart },
    tangentEnd: { ...s.tangentEnd }
  }))
  es.regions = network.regions.map((region) => copyVectorRegion(region))
}

export function getLiveNetwork(es: NodeEditState): VectorNetwork {
  return {
    vertices: es.vertices.map((v) => ({ ...v })),
    segments: es.segments.map((s) => ({
      ...s,
      tangentStart: { ...s.tangentStart },
      tangentEnd: { ...s.tangentEnd }
    })),
    regions: es.regions.map((region) => copyVectorRegion(region))
  }
}

export function createVectorEditNetworkActions(
  ctx: EditorContext,
  getNodeEditState: () => NodeEditState | null,
  history: VectorEditHistory
) {
  const nodeEditHitThreshold = 8

  function nodeEditConnectEndpoints(a: number, b: number) {
    const es = getNodeEditState()
    if (!es || a === b || editsHandlesOnly(ctx.state)) return
    if (a < 0 || b < 0 || a >= es.vertices.length || b >= es.vertices.length) return
    history.begin(es)

    const removeIndex = a
    const keepIndex = b > a ? b - 1 : b
    const remap = (idx: number): number => {
      if (idx === removeIndex) return keepIndex
      return idx > removeIndex ? idx - 1 : idx
    }

    const nextVertices = es.vertices.filter((_, idx) => idx !== removeIndex)
    const nextSegments = es.segments
      .map((seg) => ({
        ...seg,
        tangentStart: { ...seg.tangentStart },
        tangentEnd: { ...seg.tangentEnd },
        start: remap(seg.start),
        end: remap(seg.end)
      }))
      .filter((seg) => seg.start !== seg.end)

    setNodeEditNetwork(es, { vertices: nextVertices, segments: nextSegments, regions: [] })
    es.selectedVertexIndices = new Set([keepIndex])
    es.selectedSegmentIndices = new Set()
    es.selectedRegions = new Set()
    es.selectedHandles = new Set()
    ctx.requestRender()
  }

  /** Splits the segment under a canvas point; false when no segment is near enough. */
  function nodeEditAddVertex(cx: number, cy: number): boolean {
    const es = getNodeEditState()
    if (!es || editsHandlesOnly(ctx.state)) return false
    const live = getLiveNetwork(es)
    const nearest = nearestPointOnNetwork(cx, cy, live, nodeEditHitThreshold / ctx.state.zoom)
    if (!nearest) return false
    history.begin(es)
    const split = splitSegmentAt(live, nearest.segmentIndex, nearest.t)
    setNodeEditNetwork(es, split.network)
    es.selectedVertexIndices = new Set([split.newVertexIndex])
    es.selectedSegmentIndices = new Set()
    es.selectedRegions = new Set()
    es.selectedHandles = new Set()
    ctx.requestRender()
    return true
  }

  function nodeEditRemoveVertex(vertexIndex: number) {
    const es = getNodeEditState()
    if (!es || editsHandlesOnly(ctx.state)) return
    const live = getLiveNetwork(es)
    const next = removeVertex(live, vertexIndex)
    if (!next) return
    history.begin(es)
    setNodeEditNetwork(es, next)
    es.selectedVertexIndices = new Set()
    es.selectedSegmentIndices = new Set()
    es.selectedRegions = new Set()
    es.selectedHandles = new Set()
    ctx.requestRender()
  }

  function nodeEditDeleteAndHealSelected() {
    const es = getNodeEditState()
    if (!es || editsHandlesOnly(ctx.state) || es.selectedVertexIndices.size === 0) return false
    if (es.selectedVertexIndices.size === es.vertices.length) return false
    const indices = [...es.selectedVertexIndices]
    if (indices.some((index) => index < 0 || index >= es.vertices.length)) return false
    history.begin(es)
    let live = getLiveNetwork(es)
    for (const index of indices.toSorted((a, b) => b - a)) {
      const next = removeVertex(live, index)
      if (!next) return false
      live = next
    }
    setNodeEditNetwork(es, live)
    es.selectedVertexIndices = new Set()
    es.selectedSegmentIndices = new Set()
    es.selectedRegions = new Set()
    es.selectedHandles = new Set()
    ctx.requestRender()
    return true
  }

  return {
    nodeEditConnectEndpoints,
    nodeEditAddVertex,
    nodeEditRemoveVertex,
    nodeEditDeleteAndHealSelected
  }
}
