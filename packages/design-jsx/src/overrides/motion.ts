import * as v from 'valibot'

import type { SceneGraph, SceneNode } from '@open-pencil/scene-graph'
import {
  keyframesSpecSchema,
  keyframeTracksFromSpec,
  presetSpecSchema,
  presetsFromSpec,
  timelineFromSpec,
  timelineSpecSchema
} from '@open-pencil/scene-graph/motion'

import { parseScriptInput } from '../schema'

/**
 * The motion an element's props give its layer: keyframes by field, the presets it applies, and,
 * on a frame, how its timeline plays.
 */
export function motionOverrides(
  graph: SceneGraph,
  props: Record<string, unknown>
): Partial<SceneNode> {
  const overrides: Partial<SceneNode> = {}
  if (props.keyframes !== undefined) {
    const spec = parseScriptInput('Invalid keyframes', keyframesSpecSchema, props.keyframes)
    overrides.keyframeTracks = keyframeTracksFromSpec(graph, spec)
  }
  if (props.presets !== undefined) {
    const spec = parseScriptInput('Invalid presets', v.array(presetSpecSchema), props.presets)
    overrides.motionPresets = presetsFromSpec(graph, spec)
  }
  if (props.timeline !== undefined) {
    const spec = parseScriptInput('Invalid timeline', timelineSpecSchema, props.timeline)
    overrides.timeline = timelineFromSpec(spec)
  }
  return overrides
}
