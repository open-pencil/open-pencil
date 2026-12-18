import type { SceneGraph } from '../graph'
import type { SceneNode } from '../types'
import { numberOf, type MotionPreset } from './presets/settings'
import { hasMotion } from './timeline'
import type { KeyframeTrack } from './types'

/** When something plays on a timeline, in seconds from its start. */
export interface MotionSpan {
  start: number
  end: number
}

/** A preset a layer applies, where it sits among the layer's presets, and when it plays. */
export interface MotionOutlinePreset extends MotionSpan {
  preset: MotionPreset
  index: number
}

/** A field a layer keys, by the address its track is kept under. */
export interface MotionOutlineTrack extends MotionSpan {
  address: string
  track: KeyframeTrack
}

/** A layer that moves on a timeline, with what moves it and when it moves at all. */
export interface MotionOutlineLayer extends MotionSpan {
  node: SceneNode
  presets: MotionOutlinePreset[]
  tracks: MotionOutlineTrack[]
}

/** When a preset plays: from its offset for its duration, its kind's default if it sets none. */
export function presetSpan(preset: MotionPreset): MotionSpan {
  return { start: preset.offset, end: preset.offset + numberOf(preset, 'duration') }
}

/** A layer's motion as a timeline shows it: its presets, keyed fields, and when it moves at all. */
export function motionLayerOutline(node: SceneNode): MotionOutlineLayer {
  const presets = node.motionPresets.map((preset, index) => ({
    preset,
    index,
    ...presetSpan(preset)
  }))
  const tracks = Object.entries(node.keyframeTracks).flatMap(([address, track]) => {
    const first = track.keyframes.at(0)
    const last = track.keyframes.at(-1)
    return first && last ? [{ address, track, start: first.time, end: last.time }] : []
  })
  let start = Infinity
  let end = -Infinity
  for (const span of [...presets, ...tracks]) {
    start = Math.min(start, span.start)
    end = Math.max(end, span.end)
  }
  return { node, presets, tracks, start, end }
}

/**
 * The layers under `rootId` that move on its timeline, each with its presets and keyed fields,
 * topmost first as a layers list shows them. The root itself is left out: it holds the timeline.
 */
export function motionOutline(graph: SceneGraph, rootId: string): MotionOutlineLayer[] {
  const layers: MotionOutlineLayer[] = []
  const visit = (id: string) => {
    const node = graph.getNode(id)
    if (!node) return
    if (hasMotion(node)) layers.push(motionLayerOutline(node))
    for (const child of node.childIds.toReversed()) visit(child)
  }
  for (const child of graph.getNode(rootId)?.childIds.toReversed() ?? []) visit(child)
  return layers
}
