import type { SceneGraph, SceneNode } from '@open-pencil/scene-graph'
import type { KeyframeTrack, MotionTimeline } from '@open-pencil/scene-graph/motion'
import {
  animationSlide,
  layerAnimationTracks,
  timedBuild,
  type TimedLayer,
  type TimedStep
} from '@open-pencil/scene-graph/slides'
import { resolveMotion } from '@open-pencil/scene-graph/variables'

/** A layer's step in its slide's build, as an export plays it. */
export interface BuildPlay {
  /** Which step of the slide's build it plays in, from 0. */
  step: number
  /** Whether the step waits for a click, rather than playing as the slide appears. */
  onClick: boolean
  /** The layer with its step as keyframe tracks over the step's time, and that time. */
  node: SceneNode
  timeline: MotionTimeline
}

/** Seconds a step with no length of its own takes, so it still has a start to wait at. */
const INSTANT = 0.001

/** Shifts a track's keyframes later by `seconds`, for a layer that plays after others in its step. */
function later(track: KeyframeTrack, seconds: number): KeyframeTrack {
  return {
    ...track,
    keyframes: track.keyframes.map((keyframe) => ({ ...keyframe, time: keyframe.time + seconds }))
  }
}

/**
 * A layer's build animation as keyframes over its step: its slide or fade, starting after the
 * layers before it in the step, with the step's own length as the timeline, played once, and
 * waiting for a click when the step does. Null for a layer with no animation on a slide.
 */
export function buildPlay(
  graph: SceneGraph,
  node: SceneNode,
  stepsOf: (slideId: string) => TimedStep[],
  /** Whether the slide is on the page, where its clicks play its steps; without it, steps play. */
  clickable: (slideId: string) => boolean
): BuildPlay | null {
  const { animation } = node
  const slide = animation ? animationSlide(graph, node.id) : undefined
  if (!animation || !slide) return null
  const steps = stepsOf(slide.id)
  let found: { index: number; step: TimedStep; layer: TimedLayer } | undefined
  for (const [index, step] of steps.entries()) {
    const layer = step.layers.find((each) => each.id === node.id)
    if (layer) found = { index, step, layer }
  }
  if (!found) return null
  const { easing } = resolveMotion(graph, animation, node.id)
  // The build's fade scales the layer's own opacity, as the presenter draws it.
  const tracks = Object.fromEntries(
    Object.entries(layerAnimationTracks(animation, easing, found.layer.seconds)).map(
      ([address, track]) => [
        address,
        address === 'opacity' ? { ...track, operation: 'SCALE' as const } : track
      ]
    )
  )
  const keyed = Object.fromEntries(
    Object.entries(tracks).map(([address, track]) => [
      address,
      later(
        animation.easingVariableId
          ? {
              ...track,
              keyframes: track.keyframes.map((keyframe) => ({
                ...keyframe,
                easingVariableId: animation.easingVariableId
              }))
            }
          : track,
        found.layer.start
      )
    ])
  )
  const onClick = found.step.onClick && clickable(slide.id)
  return {
    step: found.index,
    onClick,
    node: { ...node, keyframeTracks: keyed, motionPresets: [] },
    // A step with no length still waits, hidden, for its click, then shows at once.
    timeline: {
      duration: Math.max(found.step.seconds, INSTANT),
      loop: false,
      autoplay: !onClick,
      muted: true
    }
  }
}

/** Every slide's build, timed once for the document. */
export function buildSteps(graph: SceneGraph): (slideId: string) => TimedStep[] {
  const cache = new Map<string, TimedStep[]>()
  return (slideId) => {
    let steps = cache.get(slideId)
    if (!steps) {
      steps = timedBuild(graph, slideId)
      cache.set(slideId, steps)
    }
    return steps
  }
}

/**
 * Plays a slide's next build step on a click on the slide, or on →, Space, or Enter for the
 * first slide with a step left: the paused layers of the lowest step start. Exported pages carry
 * it as it is, with no other script; fragments put on one page together each carry a copy, of
 * which the first one listens.
 */
export const BUILD_SCRIPT = `(() => {
  const root = document.documentElement
  if (root.hasAttribute('data-builds-played')) return
  root.setAttribute('data-builds-played', '')
  const next = (slide) => {
    const waiting = [...slide.querySelectorAll('[data-build-step]')].filter((layer) =>
      getComputedStyle(layer).animationPlayState.includes('paused')
    )
    if (waiting.length === 0) return false
    const step = Math.min(...waiting.map((layer) => Number(layer.dataset.buildStep)))
    for (const layer of waiting)
      if (Number(layer.dataset.buildStep) === step) layer.style.animationPlayState = 'running'
    return true
  }
  document.addEventListener('click', (event) => {
    const slide = event.target instanceof Element && event.target.closest('[data-build-slide]')
    if (slide) next(slide)
  })
  document.addEventListener('keydown', (event) => {
    if (!['ArrowRight', ' ', 'Enter'].includes(event.key)) return
    for (const slide of document.querySelectorAll('[data-build-slide]')) if (next(slide)) break
  })
})()`
