import { collectionVariables, variableCSSNames } from '#dom-css/tokens/names'
import { easingToCSS } from '#dom-css/tokens/values'
import type { DesignElement } from '#dom-css/types'

import type { SceneGraph, SceneNode } from '@open-pencil/scene-graph'
import {
  hasMotion,
  keyframeEasing,
  motionTimeline,
  type Keyframe,
  type MotionTarget
} from '@open-pencil/scene-graph/motion'
import { liveVariable } from '@open-pencil/scene-graph/variables'
import { appendAll } from '@open-pencil/std/arrays'

import { layerAnimationCSS } from './css'
import type { StyleOf } from './plan'
import { layerMotion } from './script'

export { layerAnimationCSS, type LayerAnimationCSS } from './css'
export type { StyleOf } from './plan'
export { layerMotion } from './script'

/**
 * What the projection of one document needs to animate its layers: the `@keyframes` rules its
 * layers name, written once each, and the CSS names of the Easing variables keyframes follow.
 */
export interface MotionProjection {
  graph: SceneGraph
  keyframes: string[]
  easingCSS: (keyframe: Keyframe, nodeId: string) => string
}

export function motionProjection(graph: SceneGraph): MotionProjection {
  let names: Map<string, string> | undefined
  return {
    graph,
    keyframes: [],
    // A keyframe following an Easing variable names its token, the curve it gives beside it; a
    // variable without a token gives its curve as it is.
    easingCSS(keyframe, nodeId) {
      const own = easingToCSS(keyframeEasing(graph, nodeId, keyframe))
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
  return (
    graph.closest(node.id, (each) => graph.getNode(each.parentId ?? '')?.type === 'CANVAS') ?? node
  )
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
 * Animates a projected layer as its frame's timeline plays it: CSS keyframes, collected for the
 * document, and its motion for exports that play it with the Motion library. A layer that turns
 * or scales takes its own turn as `rotate`, so the scale applies along its turned sides, as on
 * the canvas.
 */
export function animateElement(
  motion: MotionProjection,
  node: SceneNode,
  element: DesignElement,
  styleOf: StyleOf,
  /** Whether its paints are the element's own, not a drawing's inside it, such as a vector's. */
  ownPaints = true
): DesignElement {
  if (!hasMotion(node)) return element
  const timeline = motionTimeline(timelineOwner(motion.graph, node))
  const resolveEasing = (keyframe: Keyframe) => keyframeEasing(motion.graph, node.id, keyframe)
  // A vector's paths draw its paints, which the box's background would not change.
  const plays = (target: MotionTarget) => ownPaints || target.kind !== 'paint'
  const animated = layerAnimationCSS({
    node,
    timeline,
    name: animationName(node),
    styleOf,
    easingOf: (keyframe) => motion.easingCSS(keyframe, node.id),
    resolveEasing,
    plays
  })
  if (!animated) return element
  const style = { ...element.inlineStyle }
  const turns = animated.keyframes.some((rule) => /\b(rotate|scale):/.test(rule))
  if (turns && node.rotation !== 0 && style.transform === `rotate(${node.rotation}deg)`) {
    delete style.transform
    style.rotate = `${node.rotation}deg`
  }
  style.animation = animated.animation
  appendAll(motion.keyframes, animated.keyframes)
  const played = layerMotion({ node, timeline, styleOf, easingOf: resolveEasing, plays })
  return { ...element, inlineStyle: style, ...(played && { motion: played }) }
}
