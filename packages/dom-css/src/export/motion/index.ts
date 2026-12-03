import { collectionVariables, variableCSSNames } from '#dom-css/tokens/names'
import { easingToCSS } from '#dom-css/tokens/values'
import type { DesignStyleDeclaration } from '#dom-css/types'

import type { SceneGraph, SceneNode } from '@open-pencil/scene-graph'
import { motionTimeline, type Keyframe } from '@open-pencil/scene-graph/motion'
import { liveVariable } from '@open-pencil/scene-graph/variables'
import { appendAll } from '@open-pencil/std/arrays'

import { layerAnimationCSS, type StyleOf } from './keyframes'

export { layerAnimationCSS, type LayerAnimationCSS, type StyleOf } from './keyframes'

/**
 * What the projection of one document needs to animate its layers: the `@keyframes` rules its
 * layers name, written once each, and the CSS names of the Easing variables keyframes follow.
 */
export interface MotionProjection {
  keyframes: string[]
  easingCSS: (keyframe: Keyframe) => string
}

export function motionProjection(graph: SceneGraph): MotionProjection {
  let names: Map<string, string> | undefined
  return {
    keyframes: [],
    // A keyframe following an Easing variable names its token, its own easing beside it.
    easingCSS(keyframe) {
      const own = easingToCSS(keyframe.easing)
      const variable = liveVariable(graph, keyframe.easingVariableId, 'EASING')
      if (!variable) return own
      names ??= variableCSSNames(collectionVariables(graph))
      const name = names.get(variable.id)
      return name ? `var(--${name}, ${own})` : own
    }
  }
}

/** The frame whose timeline a layer plays on: the top-level layer holding it, or itself. */
function timelineOwner(graph: SceneGraph, node: SceneNode): SceneNode {
  let owner = node
  for (let parent = graph.getNode(owner.parentId ?? ''); parent && parent.type !== 'CANVAS';) {
    owner = parent
    parent = graph.getNode(parent.parentId ?? '')
  }
  return owner
}

/** A name for a layer's keyframes from its own name and ID, the same each time it is exported. */
function animationName(node: SceneNode): string {
  const slug = node.name
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
  const id = node.id.replace(/[^a-zA-Z0-9]+/g, '-')
  return `${/^[a-z]/.test(slug) ? slug : `layer-${slug}`.replace(/-$/, '')}-${id}`
}

/**
 * Animates `style`, the layer's projected style, as its frame's timeline plays it, and collects
 * the `@keyframes` it names. A layer that turns or scales takes its own turn as `rotate`, so the
 * scale applies along its turned sides, as on the canvas.
 */
export function addLayerAnimation(
  motion: MotionProjection,
  graph: SceneGraph,
  node: SceneNode,
  style: DesignStyleDeclaration,
  styleOf: StyleOf
): void {
  if (Object.keys(node.keyframeTracks).length === 0 && node.motionPresets.length === 0) return
  const animated = layerAnimationCSS({
    graph,
    node,
    timeline: motionTimeline(timelineOwner(graph, node)),
    name: animationName(node),
    styleOf,
    easingOf: motion.easingCSS
  })
  if (!animated) return
  const turns = animated.keyframes.some((rule) => /\b(rotate|scale):/.test(rule))
  if (turns && node.rotation !== 0 && style.transform === `rotate(${node.rotation}deg)`) {
    delete style.transform
    style.rotate = `${node.rotation}deg`
  }
  style.animation = animated.animation
  appendAll(motion.keyframes, animated.keyframes)
}
