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

/** The easing Figma gives a keyframe added without one: a symmetric curve, (0.5, 0, 0.5, 1). */
export function defaultKeyframeEasing(): Easing {
  return { easing: 'CUSTOM_CUBIC', bezier: { x1: 0.5, y1: 0, x2: 0.5, y2: 1 } }
}
