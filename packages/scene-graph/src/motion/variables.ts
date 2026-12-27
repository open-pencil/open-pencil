import { mapValues } from 'es-toolkit/object'

import type { SceneNode } from '../types'

/** The EASING variables a layer's keyframes follow. */
export function keyframeVariableIds(node: Pick<SceneNode, 'keyframeTracks'>): string[] {
  return Object.values(node.keyframeTracks).flatMap((track) =>
    track.keyframes.flatMap((keyframe) =>
      keyframe.easingVariableId === undefined ? [] : [keyframe.easingVariableId]
    )
  )
}

/**
 * A layer's keyframe tracks following other variables, as a copy into another document names
 * them; a variable `map` gives nothing for is let go, and the keyframe keeps its own easing.
 */
export function mapKeyframeVariables(
  node: Pick<SceneNode, 'keyframeTracks'>,
  map: (variableId: string) => string | undefined
): Pick<SceneNode, 'keyframeTracks'> {
  return {
    keyframeTracks: mapValues(node.keyframeTracks, (track) => ({
      ...track,
      keyframes: track.keyframes.map(({ easingVariableId, ...keyframe }) => {
        const mapped = easingVariableId === undefined ? undefined : map(easingVariableId)
        return structuredClone(
          mapped === undefined ? keyframe : { ...keyframe, easingVariableId: mapped }
        )
      })
    }))
  }
}
