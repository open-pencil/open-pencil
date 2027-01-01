import { useRafFn } from '@vueuse/core'
import { uniq } from 'es-toolkit'
import { animate } from 'motion-v'
import { onScopeDispose } from 'vue'

import type { LayerMotion, MotionEase } from '@open-pencil/dom-css/export'
import { springStretchPosition } from '@open-pencil/scene-graph/motion'

type Controls = ReturnType<typeof animate>

/** Motion's easing for a stretch, a spring as the function of progress it eases by. */
function easingOf(ease: MotionEase) {
  if (typeof ease === 'object' && 'spring' in ease)
    return (progress: number) => springStretchPosition(ease.spring, progress)
  return ease
}

/**
 * A layer's motion as Motion's `animate` takes it: each value's keyframes, and its own times and
 * easings over the timeline. A layer turned at rest keeps its turn, which Motion's transform
 * would otherwise replace.
 */
function animation(motion: LayerMotion) {
  const keyframes: Record<string, (string | number)[]> = {}
  const options: Record<string, object> = {}
  for (const [name, value] of Object.entries(motion.values)) {
    keyframes[name] = value.keyframes
    options[name] = {
      duration: motion.duration,
      times: value.times,
      ease: value.ease.map(easingOf)
    }
  }
  if (motion.rotate !== 0 && !Object.hasOwn(keyframes, 'rotate'))
    keyframes.rotate = [motion.rotate, motion.rotate]
  return { keyframes, options: { duration: motion.duration, ...options } }
}

/** Motion's transform values, which it writes as the element's `transform`. */
const TRANSFORM_VALUES = new Set(['x', 'y', 'rotate', 'scale', 'scaleX', 'scaleY'])

/** The inline style properties an animation of `values` writes. */
const writtenProperties = (values: string[]) =>
  uniq(
    values.map((name) =>
      TRANSFORM_VALUES.has(name)
        ? 'transform'
        : name.replace(/[A-Z]/g, (c) => `-${c.toLowerCase()}`)
    )
  )

/** What an element's inline style holds for `properties`. */
const inlineValues = (element: HTMLElement | SVGElement, properties: Iterable<string>) =>
  new Map([...properties].map((property) => [property, element.style.getPropertyValue(property)]))

/**
 * Stops an animation and gives the element back its own inline style, which Motion's stop would
 * otherwise leave at the last moment played: what the page patched in since the last frame the
 * animation drew, as a new design does when it renders, or else what it had before playing.
 */
function stopped(element: HTMLElement | SVGElement, played: Played) {
  const now = inlineValues(element, played.before.keys())
  played.controls.stop()
  for (const [property, before] of played.before) {
    const patched = now.get(property) !== played.drawn.get(property)
    const value = patched ? (now.get(property) ?? '') : before
    if (value) element.style.setProperty(property, value)
    else element.style.removeProperty(property)
  }
}

interface Played {
  element: HTMLElement | SVGElement
  motion: LayerMotion
  /** The frame whose timeline the layer plays on. */
  frameId: string
  controls: Controls
  /** The inline style the animation's properties had before it played. */
  before: Map<string, string>
  /** What they held as of the animation's last frame. */
  drawn: Map<string, string>
}

/** Plays islands' layers' motion on timelines the caller keeps. */
export interface IslandTimeline {
  /** Whether a timeline plays, so layers with motion are given to it. */
  readonly playing: boolean
  /**
   * Takes a rendered layer's element, its motion and the frame whose timeline it plays on, or lets
   * it go when the element is gone.
   */
  register(path: string, element: Element | null, motion: LayerMotion, frameId: string): void
}

/**
 * The timeline an island's layers play on: each layer's motion as a Motion animation, held
 * paused and set every frame to `time`, the position the canvas draws its frame's timeline at, so
 * the island and the canvas around it show the same moment. `time` of no frame is the island's own;
 * without one, layers rest as designed.
 */
export function useIslandTimeline(time: (frameId?: string) => number | null): IslandTimeline {
  const playing = new Map<string, Played>()
  const stop = (path: string) => {
    const current = playing.get(path)
    if (current) stopped(current.element, current)
    playing.delete(path)
  }
  useRafFn(() => {
    for (const played of playing.values()) {
      const at = time(played.frameId)
      if (at === null) continue
      // What the animation drew last frame, before this one moves it on.
      played.drawn = inlineValues(played.element, played.before.keys())
      played.controls.time = at
    }
  })
  onScopeDispose(() => {
    for (const path of playing.keys()) stop(path)
  })
  return {
    get playing() {
      return time() !== null
    },
    register(path, element, motion, frameId) {
      const current = playing.get(path)
      if (current?.element === element && current.motion === motion && current.frameId === frameId)
        return
      stop(path)
      if (!(element instanceof HTMLElement || element instanceof SVGElement) || time() === null)
        return
      const { keyframes, options } = animation(motion)
      const before = inlineValues(element, writtenProperties(Object.keys(keyframes)))
      const controls = animate(element, keyframes, options)
      controls.pause()
      controls.time = time(frameId) ?? 0
      playing.set(path, {
        element,
        motion,
        frameId,
        controls,
        before,
        drawn: inlineValues(element, before.keys())
      })
    }
  }
}
