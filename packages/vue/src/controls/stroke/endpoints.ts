import { computed, type ComputedRef } from 'vue'

import type { Editor } from '@open-pencil/core'
import { deleteVectorParts } from '@open-pencil/core/vector'
import type { SceneGraph, SceneNode, StrokeCap, VectorNetwork } from '@open-pencil/scene-graph'
import {
  arrowEndpointAngle,
  isArrowCap,
  openPathEnds,
  vertexCap
} from '@open-pencil/scene-graph/arrow-caps'
import { getNodeLocalMatrix } from '@open-pencil/scene-graph/coordinate'
import { cloneVectorNetwork } from '@open-pencil/scene-graph/copy'
import { findInstanceAncestor } from '@open-pencil/scene-graph/instances'
import { strokeRuns } from '@open-pencil/scene-graph/paths'
import { straightNetwork } from '@open-pencil/scene-graph/vector-network'
import { appendAll } from '@open-pencil/std/arrays'

type Side = 'start' | 'end'
const CHANGE_ENDPOINTS = 'Change stroke endpoints'

/**
 * What the selected strokes' ends offer, as Figma's Stroke panel does: a cap for the start and
 * the end of one open path, or one cap for all the ends of branched and separate paths. A cap the
 * layers do not share is undefined.
 */
export type StrokeEndpoints =
  | { kind: 'pair'; start?: StrokeCap; end?: StrokeCap; canSwap: boolean }
  | { kind: 'all'; cap?: StrokeCap }

/** The path a layer's stroke runs along, or null without one whose ends can be capped. */
function strokedPath(node: SceneNode): VectorNetwork | null {
  if (node.strokes.length === 0) return null
  // A vertex override applies to every stroke. Preserve distinct per-paint caps.
  if (node.strokes.some((stroke) => (stroke.cap ?? node.strokeCap) !== node.strokeCap)) return null
  if (node.type === 'VECTOR') return node.vectorNetwork
  if (node.type !== 'LINE') return null
  return straightNetwork({ x: 0, y: 0 }, { x: node.width, y: node.height })
}

/** Follow the stroke through reversed segments. Branches and separate contours have no single pair. */
function pathEnds(graph: SceneGraph, node: SceneNode) {
  const network = strokedPath(node)
  if (!network || network.regions.length) return null
  // A line becomes a vector when its ends differ, which a layer in an instance cannot.
  if (node.type === 'LINE' && findInstanceAncestor(graph, node.id)) return null
  const runs = strokeRuns(network.segments)
  if (runs.length !== 1 || runs[0].closed) return null
  const [run] = runs

  const order = [run.start]
  for (const index of run.segments) {
    const segment = network.segments[index]
    // A self-loop meets its vertex twice, even though strokeRuns visits the segment once.
    if (segment.start === segment.end) return null
    const current = order[order.length - 1]
    order.push(segment.start === current ? segment.end : segment.start)
  }

  // A coincident straight segment has no direction, so the canvas draws no head there.
  const endpoint = (side: Side) => {
    const step = side === 'start' ? 1 : -1
    let i = side === 'start' ? 0 : order.length - 1
    const index = order[i]
    const hidden: number[] = []
    while (i + step >= 0 && i + step < order.length) {
      const edge = run.segments[Math.min(i, i + step)]
      const at = network.segments[edge].start === order[i] ? 'start' : 'end'
      if (arrowEndpointAngle(network, edge, at) !== null) break
      hidden.push(order[i])
      i += step
    }
    const own = vertexCap(network.vertices[index], node.strokeCap)
    const cap: StrokeCap = hidden.length > 0 && isArrowCap(own) ? 'NONE' : own
    return { index, anchor: order[i], hidden, cap }
  }
  const start = endpoint('start')
  if (start.hidden.length === run.segments.length) return null
  return { node, network, start, end: endpoint('end') }
}

type PathEnds = NonNullable<ReturnType<typeof pathEnds>>

/** The caps of a layer's open ends that point somewhere, or null when it has none. */
function openCaps(node: SceneNode): StrokeCap[] | null {
  const network = strokedPath(node)
  if (!network) return null
  const caps = openPathEnds(network, node.strokeCap)
    .filter(({ segment, side }) => arrowEndpointAngle(network, segment, side) !== null)
    .map(({ cap }) => cap)
  return caps.length > 0 ? caps : null
}

/** The value every item holds, or undefined when they differ. */
function sharedValue<T>(values: readonly T[]): T | undefined {
  return values.every((value) => value === values[0]) ? values[0] : undefined
}

/** The first stored segment sets the run's direction. Its replacement may point the other way. */
function pruneEnds(network: VectorNetwork, remove: number[], start: number): VectorNetwork {
  const pruned = deleteVectorParts(network, [], remove)
  const newStart = start - remove.filter((index) => index < start).length
  if (strokeRuns(pruned.segments)[0].start !== newStart) {
    const first = pruned.segments[0]
    pruned.segments[0] = {
      start: first.end,
      end: first.start,
      tangentStart: first.tangentEnd,
      tangentEnd: first.tangentStart
    }
  }
  return pruned
}

/** The layer's own cap once its ends take `start` and `end`: the one they share, or a plain one. */
function layerCap(node: SceneNode, start: StrokeCap, end: StrokeCap): StrokeCap {
  if (start === end) return start
  return isArrowCap(node.strokeCap) ? 'NONE' : node.strokeCap
}

/** What makes a line a vector in the same place: a line turns about its start, a vector its centre. */
function asVector(line: SceneNode): Partial<SceneNode> {
  const before = getNodeLocalMatrix(line)
  const after = getNodeLocalMatrix({ ...line, type: 'VECTOR' })
  return {
    type: 'VECTOR',
    x: line.x + before[2] - after[2],
    y: line.y + before[5] - after[5]
  }
}

/**
 * Gives a path's ends their caps. A line becomes a vector, as Figma saves one whose ends were
 * set: its stroke then runs along the line rather than to one side of it.
 */
function setCaps(editor: Editor, path: PathEnds, start: StrokeCap, end: StrokeCap) {
  if (start === path.start.cap && end === path.end.cap) return
  const { node } = path
  const network = cloneVectorNetwork(path.network)
  const strokeCap = layerCap(node, start, end)
  const remove: number[] = []
  for (const side of ['start', 'end'] as const) {
    const point = path[side]
    const cap = side === 'start' ? start : end
    // Only placing a head on a collapsed end needs to remove its duplicate anchors.
    if (isArrowCap(cap)) appendAll(remove, point.hidden)
    const vertex = network.vertices[isArrowCap(cap) ? point.anchor : point.index]
    if (cap === strokeCap) delete vertex.strokeCap
    else vertex.strokeCap = cap
  }
  const startIndex = isArrowCap(start) ? path.start.anchor : path.start.index
  const vectorNetwork = remove.length ? pruneEnds(network, remove, startIndex) : network
  const changes: Partial<SceneNode> = { vectorNetwork }
  if (node.type === 'LINE') Object.assign(changes, asVector(node))
  if (strokeCap !== node.strokeCap) changes.strokeCap = strokeCap
  if (node.strokeGeometry.length) changes.strokeGeometry = []
  editor.updateNodeWithUndo(node.id, changes, CHANGE_ENDPOINTS)
}

/** The selected strokes' ends, and setting them; `setEveryCap` gives each whole layer one cap. */
export function createStrokeEndpoints(
  editor: Editor,
  nodes: ComputedRef<SceneNode[]>,
  setEveryCap: (cap: StrokeCap) => void
) {
  const paths = computed(() => {
    const selected = nodes.value.map((node) => pathEnds(editor.graph, node))
    return selected.every((path) => path !== null) ? selected : []
  })

  const state = computed<StrokeEndpoints | null>(() => {
    if (paths.value.length > 0) {
      return {
        kind: 'pair',
        start: sharedValue(paths.value.map((path) => path.start.cap)),
        end: sharedValue(paths.value.map((path) => path.end.cap)),
        canSwap: paths.value.some((path) => path.start.cap !== path.end.cap)
      }
    }
    const caps = nodes.value.map(openCaps)
    if (caps.length === 0 || !caps.every((ends) => ends !== null)) return null
    return { kind: 'all', cap: sharedValue(caps.flat()) }
  })

  function edit(action: (path: PathEnds) => void) {
    const selected = paths.value
    const run = () => selected.forEach(action)
    if (selected.length > 1) editor.undo.runBatch(CHANGE_ENDPOINTS, run)
    else run()
  }

  return {
    state,
    set(side: Side, cap: StrokeCap) {
      edit((path) =>
        setCaps(
          editor,
          path,
          side === 'start' ? cap : path.start.cap,
          side === 'end' ? cap : path.end.cap
        )
      )
    },
    /** Gives every open end of the selected layers one cap. */
    setAll(cap: StrokeCap) {
      if (state.value?.kind === 'all') setEveryCap(cap)
    },
    swap: () => edit((path) => setCaps(editor, path, path.end.cap, path.start.cap))
  }
}
