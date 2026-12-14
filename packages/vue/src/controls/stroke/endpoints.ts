import { computed, type ComputedRef } from 'vue'

import type { Editor } from '@open-pencil/core'
import { deleteVectorParts } from '@open-pencil/core/vector'
import type { SceneNode, StrokeCap } from '@open-pencil/scene-graph'
import {
  arrowEndpointAngle,
  isArrowCap,
  type ArrowCapKind
} from '@open-pencil/scene-graph/arrow-caps'
import { cloneVectorNetwork } from '@open-pencil/scene-graph/copy'
import { strokeRuns } from '@open-pencil/scene-graph/paths'
import { appendAll } from '@open-pencil/std/arrays'

type Side = 'start' | 'end'
type Head = ArrowCapKind | 'NONE'
const CHANGE_ENDPOINTS = 'Change stroke endpoints'

/** Follow the stroke through reversed segments. Branches and separate contours have no single pair. */
function pathEnds(node: SceneNode) {
  const network = node.vectorNetwork
  if (node.type !== 'VECTOR' || !network || network.regions.length || !node.strokes.length)
    return null
  // A vertex override applies to every stroke. Preserve distinct per-paint caps.
  if (node.strokes.some((stroke) => (stroke.cap ?? node.strokeCap) !== node.strokeCap)) return null
  const runs = strokeRuns(network.segments)
  if (runs.length !== 1 || runs[0].closed) return null
  const [run] = runs

  const order = [run.start]
  for (const index of run.segments) {
    const segment = network.segments[index]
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
    const cap = network.vertices[index].strokeCap ?? node.strokeCap
    const head: Head = hidden.length === 0 && isArrowCap(cap) ? cap : 'NONE'
    return { index, anchor: order[i], hidden, head }
  }
  const start = endpoint('start')
  if (start.hidden.length === run.segments.length) return null
  return { node, network, start, end: endpoint('end') }
}

type PathEnds = NonNullable<ReturnType<typeof pathEnds>>

function setHeads(editor: Editor, path: PathEnds, start: Head, end: Head) {
  if (start === path.start.head && end === path.end.head) return
  const { node } = path
  const network = cloneVectorNetwork(path.network)
  const fallback = isArrowCap(node.strokeCap) ? 'NONE' : node.strokeCap
  const strokeCap = start === end && isArrowCap(start) && fallback === 'NONE' ? start : fallback
  const remove: number[] = []
  for (const side of ['start', 'end'] as const) {
    const point = path[side]
    const head = side === 'start' ? start : end
    if (point.head === head && strokeCap === node.strokeCap) continue
    // Only placing a head on a collapsed end needs to remove its duplicate anchors.
    if (head !== 'NONE') appendAll(remove, point.hidden)
    const vertex = network.vertices[head === 'NONE' ? point.index : point.anchor]
    const cap = head === 'NONE' ? fallback : head
    if (cap === strokeCap) delete vertex.strokeCap
    else vertex.strokeCap = cap
  }
  const vectorNetwork = remove.length ? deleteVectorParts(network, [], remove) : network
  const changes: Partial<SceneNode> = { vectorNetwork }
  if (strokeCap !== node.strokeCap) changes.strokeCap = strokeCap
  if (node.strokeGeometry.length) changes.strokeGeometry = []
  editor.updateNodeWithUndo(node.id, changes, CHANGE_ENDPOINTS)
}

export function createStrokeEndpoints(editor: Editor, nodes: ComputedRef<SceneNode[]>) {
  const paths = computed(() => {
    const selected = nodes.value.map(pathEnds)
    return selected.every((path) => path !== null) ? selected : []
  })

  function shared(side: Side) {
    const first = paths.value[0]?.[side].head
    return paths.value.every((path) => path[side].head === first) ? first : undefined
  }

  function edit(action: (path: PathEnds) => void) {
    const selected = paths.value
    const run = () => selected.forEach(action)
    if (selected.length > 1) editor.undo.runBatch(CHANGE_ENDPOINTS, run)
    else run()
  }

  return {
    state: computed(() =>
      paths.value.length
        ? {
            start: shared('start'),
            end: shared('end'),
            canSwap: paths.value.some((path) => path.start.head !== path.end.head)
          }
        : null
    ),
    set(side: Side, value: StrokeCap) {
      if (value !== 'NONE' && !isArrowCap(value)) return
      edit((path) =>
        setHeads(
          editor,
          path,
          side === 'start' ? value : path.start.head,
          side === 'end' ? value : path.end.head
        )
      )
    },
    swap: () => edit((path) => setHeads(editor, path, path.end.head, path.start.head))
  }
}
