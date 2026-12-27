import type { Editor, NodeEditState } from '@open-pencil/core'
import { SNAP_THRESHOLD_SCREEN_PX } from '@open-pencil/core/constants'
import type { Vector } from '@open-pencil/scene-graph/primitives'

import { placePathPoint } from '#vue/shared/input/snap/point'
import type { DragState } from '#vue/shared/input/types'

/** Figma: a Bend press that moves this many screen pixels or less is a click. */
const BEND_CLICK_PX = 4
/** Figma: the bend starts once the cursor is this many screen pixels from the press. */
const BEND_START_PX = 8

/** What picking a bend's handle reads from the edit session. */
export type CanvasNodeEditState = Pick<NodeEditState, 'segments' | 'vertices'>

export function resolveBendTargetHandle(
  es: CanvasNodeEditState | null,
  vertexIndex: number,
  samples: Vector[]
): { segmentIndex: number; tangentField: 'tangentStart' | 'tangentEnd' } | null {
  if (!es || samples.length === 0) return null
  const vertex = es.vertices.at(vertexIndex)
  if (!vertex) return null
  const vx = vertex.x
  const vy = vertex.y

  const sampleVector = samples.reduce(
    (acc, p) => ({ x: acc.x + (p.x - vx), y: acc.y + (p.y - vy) }),
    { x: 0, y: 0 }
  )
  const sampleLen = Math.hypot(sampleVector.x, sampleVector.y)
  if (sampleLen < 1e-6) return null
  const sampleDir = { x: sampleVector.x / sampleLen, y: sampleVector.y / sampleLen }

  let best: { segmentIndex: number; tangentField: 'tangentStart' | 'tangentEnd' } | null = null
  let bestDot = -Infinity
  for (let i = 0; i < es.segments.length; i++) {
    const seg = es.segments[i]
    let tangentField: 'tangentStart' | 'tangentEnd'
    let neighborIndex: number
    let tangent: Vector
    if (seg.start === vertexIndex) {
      tangentField = 'tangentStart'
      neighborIndex = seg.end
      tangent = seg.tangentStart
    } else if (seg.end === vertexIndex) {
      tangentField = 'tangentEnd'
      neighborIndex = seg.start
      tangent = seg.tangentEnd
    } else {
      continue
    }

    const neighbor = es.vertices[neighborIndex]

    const tangentLen = Math.hypot(tangent.x, tangent.y)
    const base = tangentLen > 1e-6 ? tangent : { x: neighbor.x - vx, y: neighbor.y - vy }
    const baseLen = Math.hypot(base.x, base.y)
    if (baseLen < 1e-6) continue
    const dir = { x: base.x / baseLen, y: base.y / baseLen }
    const dot = dir.x * sampleDir.x + dir.y * sampleDir.y
    if (dot > bestDot) {
      bestDot = dot
      best = { segmentIndex: i, tangentField }
    }
  }
  return best
}

/**
 * Bends the point toward the cursor, as Figma's Bend tool does: the handle reaches the cursor,
 * lined up with the path's other points or on the half-pixel grid, and the opposite handle
 * mirrors it unless Alt holds it. A handle that reaches back onto the point snaps to it, which
 * takes it away.
 */
export function handleBendHandleMove(
  d: DragBend,
  cx: number,
  cy: number,
  event: MouseEvent,
  editor: Editor
): void {
  const nodeEditState = editor.getNodeEditState()
  const zoom = editor.state.zoom
  const fromPress = Math.hypot(cx - d.pressX, cy - d.pressY) * zoom
  if (fromPress > BEND_CLICK_PX) d.moved = true
  if (d.lockedMode === null) {
    if (fromPress < BEND_START_PX) return
    d.lockedMode = event.altKey ? 'independent' : 'symmetric'
  }
  // The last few positions pick the handle; while they point nowhere, newer ones replace them.
  if (d.targetSegmentIndex === null) {
    d.dragSamples = [...d.dragSamples, { x: cx, y: cy }].slice(-3)
  }
  if (d.targetSegmentIndex === null && d.dragSamples.length >= 3) pickBendSide(d, nodeEditState)
  bendTo(d, cx, cy, editor)
}

type DragBend = Extract<DragState, { type: 'bend-handle' }>

/** Picks the handle the drag pulls from the positions so far, if they point somewhere. */
function pickBendSide(d: DragBend, nodeEditState: CanvasNodeEditState | null): boolean {
  const target = resolveBendTargetHandle(nodeEditState, d.vertexIndex, d.dragSamples)
  if (!target) return false
  d.targetSegmentIndex = target.segmentIndex
  d.targetTangentField = target.tangentField
  return true
}

/** Sets the picked handle toward the cursor; nothing until the drag has picked one. */
function bendTo(d: DragBend, cx: number, cy: number, editor: Editor) {
  if (d.targetSegmentIndex === null || d.targetTangentField === null) return
  const onPoint =
    Math.hypot(cx - d.startX, cy - d.startY) * editor.state.zoom < SNAP_THRESHOLD_SCREEN_PX
  const others = (editor.getNodeEditState()?.vertices ?? []).filter(
    (_, index) => index !== d.vertexIndex
  )
  const tip = onPoint
    ? { point: { x: d.startX, y: d.startY }, guides: [] }
    : placePathPoint({ x: cx, y: cy }, others, editor)
  editor.setSnapGuides(tip.guides)
  editor.nodeEditBendHandle(
    d.vertexIndex,
    tip.point.x - d.startX,
    tip.point.y - d.startY,
    d.lockedMode === 'independent',
    d.targetSegmentIndex,
    d.targetTangentField
  )
}

/**
 * Ends a bend that has not picked a side, as a quick flick or moves that cancel out leave it:
 * the moves it had pick the side, or the last one alone, and the last one sets the handle.
 */
export function finishBend(d: DragBend, editor: Editor) {
  const last = d.dragSamples.at(-1)
  if (d.lockedMode === null || d.targetSegmentIndex !== null || !last) return
  // Moves that cancel out pick nothing; the last one alone still points somewhere.
  if (!pickBendSide(d, editor.getNodeEditState())) {
    d.dragSamples = [last]
    pickBendSide(d, editor.getNodeEditState())
  }
  bendTo(d, last.x, last.y, editor)
}
