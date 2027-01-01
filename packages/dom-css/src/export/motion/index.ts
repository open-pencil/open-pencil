import { splitSupported, whenSupported } from '#dom-css/supports'
import { collectionVariables, variableCSSNames } from '#dom-css/tokens/names'
import { easingToCSS } from '#dom-css/tokens/values'
import type { DesignElement, DesignStyleDeclaration } from '#dom-css/types'

import type { SceneGraph, SceneNode } from '@open-pencil/scene-graph'
import {
  hasMotion,
  keyframeEasing,
  motionTimeline,
  type Keyframe,
  type MotionTarget,
  type MotionTimeline
} from '@open-pencil/scene-graph/motion'
import { liveVariable } from '@open-pencil/scene-graph/variables'
import { appendAll } from '@open-pencil/std/arrays'

import { ownTurn, turnCSS, unturnedTransform } from '../turn'
import { buildPlay, buildSteps } from './build'
import { layerAnimationCSS } from './css'
import type { StyleOf } from './plan'
import { layerMotion } from './script'
import { staggeredText } from './stagger'
import type { DrawingMotion } from './vector'

export { BUILD_SCRIPT } from './build'
export { layerAnimationCSS, type LayerAnimationCSS } from './css'
export type { StyleOf } from './plan'
export { layerMotion } from './script'
export {
  animatableDrawing,
  DRAWING_PAINT_RULES,
  drawingPaints,
  type DrawingPaintValues
} from './vector'

/**
 * What the projection of one document needs to animate its layers: the `@keyframes` rules its
 * layers name, written once each, and the CSS names of the Easing variables keyframes follow.
 */
export interface MotionProjection {
  graph: SceneGraph
  keyframes: string[]
  /** Each slide's build, timed. */
  builds: ReturnType<typeof buildSteps>
  /** Whether a slide is on the page, so a click on it can play its steps. */
  onPage: (slideId: string) => boolean
  /** Whether a slide's build waits for clicks, which the page's script plays. */
  clicks: boolean
  easingCSS: (keyframe: Keyframe, nodeId: string) => string
}

export function motionProjection(
  graph: SceneGraph,
  /** The layers the document is made of, inside which a slide's clicks play its build. */
  roots: readonly string[]
): MotionProjection {
  let names: Map<string, string> | undefined
  return {
    graph,
    keyframes: [],
    builds: buildSteps(graph),
    onPage: (slideId) => graph.closest(slideId, (node) => roots.includes(node.id)) !== undefined,
    clicks: false,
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

/**
 * The frame whose timeline a layer plays on: its slide on a deck, as presenting plays a slide's
 * own timeline, or else the top-level layer holding it, or itself.
 */
function timelineOwner(graph: SceneGraph, node: SceneNode): SceneNode {
  return (
    graph.closest(node.id, (each) => each.type === 'SLIDE') ??
    graph.closest(node.id, (each) => graph.getNode(each.parentId ?? '')?.type === 'CANVAS') ??
    node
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
  /**
   * What of the layer's paint the element shows animating: its paints when they are the
   * element's own (a box's), not a drawing's inside it it cannot move; and its trims, which only
   * a drawing ready for them (`animatableDrawing`) shows.
   */
  shows: DrawingMotion = { paints: true, trims: false }
): DesignElement {
  const build = buildPlay(motion.graph, node, motion.builds, motion.onPage)
  if (build) return animateBuild(motion, node, element, styleOf, build)
  // A slide whose build waits for clicks is where a click plays its next step; its own motion
  // still plays.
  if (node.type === 'SLIDE' && motion.builds(node.id).some((step) => step.onClick))
    element = { ...element, attrs: { ...element.attrs, 'data-build-slide': '' } }
  if (!hasMotion(node)) return element
  const timeline = motionTimeline(timelineOwner(motion.graph, node))
  // A text stagger moves the text's pieces, each its own element.
  if (node.type === 'TEXT') {
    const staggered = staggeredText(node, element.children, timeline, animationName(node))
    if (staggered) {
      appendAll(motion.keyframes, staggered.keyframes)
      element = { ...element, children: staggered.children }
    }
  }
  const plays = (target: MotionTarget) => {
    if (target.kind === 'paint') return shows.paints
    if (target.kind === 'motion' && target.field.startsWith('trim')) return shows.trims
    return true
  }
  return playTracks(motion, node, element, styleOf, {
    timeline,
    name: animationName(node),
    plays
  })
}

export function animateShadowCarrier(
  motion: MotionProjection,
  node: SceneNode,
  carrier: DesignElement,
  carrierIndex: number,
  styleOf: StyleOf
): DesignElement {
  if (!hasMotion(node)) {
    return carrier
  }
  return playTracks(motion, node, carrier, styleOf, {
    timeline: motionTimeline(timelineOwner(motion.graph, node)),
    name: `${animationName(node)}-shadow-${carrierIndex + 1}`,
    plays: (target) => target.kind !== 'motion'
  })
}

/** A style whose round corners are superellipses too, so a script blends one shape into another. */
function scriptedShape(style: DesignStyleDeclaration): DesignStyleDeclaration {
  const shape = Object.hasOwn(style, 'corner-shape') ? style['corner-shape'] : 'round'
  return { ...style, 'corner-shape': shape.replace(/\bround\b/g, 'superellipse(1)') }
}

function playTracks(
  motion: MotionProjection,
  node: SceneNode,
  element: DesignElement,
  projected: StyleOf,
  {
    timeline,
    name,
    plays
  }: { timeline: MotionTimeline; name: string; plays: (target: MotionTarget) => boolean }
): DesignElement {
  const resolveEasing = (keyframe: Keyframe) => keyframeEasing(motion.graph, node.id, keyframe)
  // Keyframes hold no condition, so these play what every browser draws.
  const styleOf: StyleOf = (layer) => splitSupported(projected(layer)).plain
  const animation = (variant: string, drawn: StyleOf) =>
    layerAnimationCSS({
      node,
      timeline,
      name: variant,
      styleOf: drawn,
      easingOf: (keyframe) => motion.easingCSS(keyframe, node.id),
      resolveEasing,
      plays
    })
  const animated = animation(name, styleOf)
  if (!animated) {
    return element
  }
  const style = { ...element.inlineStyle }
  // A smoothed corner follows the layer's radius and size, so where those move, browsers with
  // `corner-shape` play keyframes of their own, under a name the condition gives.
  const smoothedStyleOf: StyleOf = (layer) => {
    const { plain, supported } = splitSupported(projected(layer))
    return { ...plain, ...supported }
  }
  const smoothed = node.cornerSmoothing > 0 ? animation(`${name}-smoothed`, smoothedStyleOf) : null
  const movesCorners = smoothed?.keyframes.some((rule) => /-radius:|corner-shape:/.test(rule))
  if (smoothed && movesCorners) {
    style[whenSupported('animation')] = smoothed.animation
    appendAll(motion.keyframes, smoothed.keyframes)
  }
  const turns = animated.keyframes.some((rule) => /\b(rotate|scale):/.test(rule))
  // Motion turns and scales a layer about its centre, whatever origin its 3D transform has.
  if (turns && Object.hasOwn(style, 'transform-origin')) {
    style.transform = unturnedTransform(node)
    delete style['transform-origin']
  }
  if (
    turns &&
    node.rotation !== 0 &&
    'transform' in style &&
    style.transform.startsWith(turnCSS(node))
  ) {
    const rest = unturnedTransform(node)
    if (rest) style.transform = rest
    else delete style.transform
    style.rotate = `${ownTurn(node)}deg`
  }
  style.animation = animated.animation
  appendAll(motion.keyframes, animated.keyframes)
  const script = { node, timeline, easingOf: resolveEasing, plays }
  const played = layerMotion({ ...script, styleOf })
  const playedSmoothed = movesCorners
    ? layerMotion({ ...script, styleOf: (layer) => scriptedShape(smoothedStyleOf(layer)) })
    : null
  if (played && playedSmoothed) played.smoothed = playedSmoothed
  return { ...element, inlineStyle: style, ...(played && { motion: played }) }
}

/**
 * Animates a layer as its slide's build plays it: its step's slide or fade as CSS keyframes over
 * the step, played as the slide appears, or paused until a click starts its step, which the
 * layer names for the page's script. The build stands in for the layer's own timeline.
 */
function animateBuild(
  motion: MotionProjection,
  node: SceneNode,
  element: DesignElement,
  styleOf: StyleOf,
  build: NonNullable<ReturnType<typeof buildPlay>>
): DesignElement {
  const animated = layerAnimationCSS({
    node: build.node,
    timeline: build.timeline,
    name: `${animationName(node)}-build`,
    styleOf,
    easingOf: (keyframe) => motion.easingCSS(keyframe, node.id),
    resolveEasing: (keyframe) => keyframeEasing(motion.graph, node.id, keyframe)
  })
  if (!animated) return element
  appendAll(motion.keyframes, animated.keyframes)
  motion.clicks ||= build.onClick
  return {
    ...element,
    inlineStyle: { ...element.inlineStyle, animation: animated.animation },
    attrs: build.onClick
      ? { ...element.attrs, 'data-build-step': String(build.step) }
      : element.attrs
  }
}
