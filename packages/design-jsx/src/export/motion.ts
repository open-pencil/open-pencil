import type { SceneGraph, SceneNode } from '@open-pencil/scene-graph'
import {
  keyframeTracksToSpec,
  presetsToSpec,
  timelineToSpec
} from '@open-pencil/scene-graph/motion'

import type { JSXProp, JSXValue } from './value'

/** The props that give a layer its motion: its keyframes, presets, and frame's timeline. */
export function collectMotionProps(node: SceneNode, graph: SceneGraph, props: JSXProp[]): void {
  const keyframes = keyframeTracksToSpec(graph, node.keyframeTracks)
  if (Object.keys(keyframes).length > 0) props.push(['keyframes', keyframes])
  if (node.motionPresets.length > 0)
    props.push(['presets', presetsToSpec(node.motionPresets) as JSXValue])
  const timeline = timelineToSpec(node.timeline)
  if (timeline) props.push(['timeline', timeline])
}
