import { appendAll } from '@open-pencil/std/arrays'

import type { SceneGraph } from '../graph'
import type { Easing, SceneNode } from '../types'
import type { MotionTimeline } from './types'

/** How a frame's timeline plays when it never set otherwise, as Figma starts one: 2 s, looping. */
export const DEFAULT_MOTION_TIMELINE: Readonly<MotionTimeline> = {
  duration: 2,
  autoplay: true,
  loop: true,
  muted: false
}

/** How a frame's timeline plays: its own settings, or the defaults. */
export function motionTimeline(node: Pick<SceneNode, 'timeline'>): MotionTimeline {
  return { ...DEFAULT_MOTION_TIMELINE, ...node.timeline }
}

/** Whether a layer animates: it has a track with a keyframe. */
export function hasKeyframes(node: Pick<SceneNode, 'keyframeTracks'>): boolean {
  return Object.values(node.keyframeTracks).some((track) => track.keyframes.length > 0)
}

/** Whether a layer moves on its timeline: it has a keyframe track or applies a preset. */
export function hasMotion(node: Pick<SceneNode, 'keyframeTracks' | 'motionPresets'>): boolean {
  return hasKeyframes(node) || node.motionPresets.length > 0
}

/** The easing Figma gives a keyframe added without one: a symmetric curve, (0.5, 0, 0.5, 1). */
export function defaultKeyframeEasing(): Easing {
  return { easing: 'CUSTOM_CUBIC', bezier: { x1: 0.5, y1: 0, x2: 0.5, y2: 1 } }
}

/**
 * The frame whose timeline a layer plays in: the top-level frame it is in, itself included. A
 * section on the page only groups frames, so each frame in one keeps its own timeline, as in Figma.
 */
export function timelineFrame(graph: SceneGraph, node: SceneNode): SceneNode | undefined {
  return graph.closest(node.id, (layer) => {
    if (layer.type === 'CANVAS' || !layer.parentId) return false
    // A section inside a frame is part of that frame, whose timeline it plays on.
    const holder = graph.closest(layer.parentId, (around) => around.type !== 'SECTION')
    return holder?.type === 'CANVAS'
  })
}

/** Whether any layer under `rootId`, its own included, has a keyframe or a preset to play. */
export function animatesUnder(graph: SceneGraph, rootId: string): boolean {
  const seen = new Set<string>()
  const pending = [rootId]
  for (let id = pending.pop(); id !== undefined; id = pending.pop()) {
    if (seen.has(id)) continue
    seen.add(id)
    const node = graph.getNode(id)
    if (!node) continue
    if (hasMotion(node)) return true
    appendAll(pending, node.childIds)
  }
  return false
}
