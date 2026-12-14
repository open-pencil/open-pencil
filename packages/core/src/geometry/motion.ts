import type { SceneGraph, SceneNode } from '@open-pencil/scene-graph'
import { getNodeLocalMatrix } from '@open-pencil/scene-graph/coordinate'
import Matrix from '@open-pencil/scene-graph/matrix'
import {
  animatedLayer,
  animatedLayersAt,
  layerMotionAt,
  type AnimatedLayer,
  type MotionTransform
} from '@open-pencil/scene-graph/motion'
import type { Vector } from '@open-pencil/scene-graph/primitives'

import { withMotionLayout } from '#core/layout/motion'

/** Where the layers a timeline animates are drawn at a moment, by ID. */
export type MotionView = ReadonlyMap<string, AnimatedLayer>

/** A frame at a moment on its own timeline, with the layers under it that animate. */
export interface TimelineMoment {
  frameId: string
  layerIds: readonly string[]
  time: number
}

/**
 * A layer whose motion is held while it is resized or turned in Motion: how far the timeline
 * moved it, and the fields it changed from the layer's own, when the edit began. The layer is
 * drawn as its own fields as the edit leaves them, moved and changed by as much.
 */
export interface HeldMotion {
  /** The layer's own fields when the edit began. */
  base: Partial<SceneNode>
  /** The fields its tracks gave it then. */
  fields: Partial<SceneNode>
  transform: MotionTransform
  /**
   * Where the edit took hold of the layer, as fractions of its drawn box: a handle on its right
   * edge is 1 across. The pointer is read where the layer rests by this grip, so the edge taken
   * follows it exactly while the box the timeline draws larger stays larger.
   */
  grip: Vector
}

/** The playhead's frame and moment, and the document version they were read at. */
export interface PlayheadMoment {
  frameId: string
  time: number
  sceneVersion: number
  /** Layers being resized or turned, drawn by what their motion was when the edit began. */
  held?: Readonly<Record<string, HeldMotion>>
}

const centreOf = (node: SceneNode) =>
  Matrix.mapPoint(getNodeLocalMatrix(node), { x: node.width / 2, y: node.height / 2 })

/**
 * A layer as it is drawn at a moment of its timeline, with its motion folded into plain fields:
 * the fields its tracks change, then its move, turn and scale about its centre as position,
 * rotation and size. Edit chrome and hit testing read layers through this, so a selection box
 * and a click land where the layer is drawn, not where it rests.
 */
export function motionProjectedNode(node: SceneNode, animated?: AnimatedLayer): SceneNode {
  if (!animated) return node
  const fielded = { ...node, ...animated.fields }
  const { x, y, rotation, scaleX, scaleY } = animated.transform
  const centre = centreOf(fielded)
  const turned = {
    ...fielded,
    rotation: fielded.rotation + rotation,
    width: fielded.width * Math.abs(scaleX),
    height: fielded.height * Math.abs(scaleY)
  }
  const at = centreOf(turned)
  return { ...turned, x: turned.x + centre.x + x - at.x, y: turned.y + centre.y + y - at.y }
}

const memo = new WeakMap<SceneGraph, { key: string; view: MotionView }>()

/** Where the playhead's frame draws its layers, read once for each moment and version. */
export function motionAtPlayhead(graph: SceneGraph, moment: PlayheadMoment): MotionView {
  const view = timelineMotion(graph, moment)
  const held = Object.entries(moment.held ?? {})
  if (held.length === 0) return view
  const moved = new Map(view)
  for (const [id, hold] of held) {
    const node = graph.getNode(id)
    if (node)
      moved.set(id, { ...view.get(id), fields: heldFields(node, hold), transform: hold.transform })
  }
  return moved
}

/** A held layer's animated fields: its own as the edit leaves them, changed as much as they were. */
function heldFields(node: SceneNode, hold: HeldMotion): Partial<SceneNode> {
  const fields: Record<string, unknown> = {}
  for (const [key, value] of Object.entries(hold.fields)) {
    const own: unknown = node[key as keyof SceneNode]
    const base: unknown = hold.base[key as keyof SceneNode]
    fields[key] =
      typeof value === 'number' && typeof own === 'number' && typeof base === 'number'
        ? own + value - base
        : value
  }
  return fields
}

function timelineMotion(graph: SceneGraph, moment: PlayheadMoment): MotionView {
  const key = `${moment.frameId}:${moment.time}:${moment.sceneVersion}`
  const known = memo.get(graph)
  if (known?.key === key) return known.view
  const view = withMotionLayout(
    graph,
    [moment.frameId],
    animatedLayersAt(graph, moment.frameId, moment.time)
  )
  memo.set(graph, { key, view })
  return view
}

/**
 * The motion of several frames, each at its own moment on its own timeline, as preview plays
 * them all at once: each frame's animated layers, laid out where their motion moves them.
 */
export function motionAtMoments(graph: SceneGraph, moments: readonly TimelineMoment[]): MotionView {
  const layers = new Map<string, AnimatedLayer>()
  for (const { layerIds, time } of moments) {
    for (const id of layerIds) {
      const node = graph.getNode(id)
      if (node) layers.set(id, animatedLayer(node, layerMotionAt(node, time, graph), time))
    }
  }
  return withMotionLayout(
    graph,
    moments.map(({ frameId }) => frameId),
    layers
  )
}
