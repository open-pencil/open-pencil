import { useRafFn } from '@vueuse/core'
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

/** Plays islands' layers' motion on a timeline the caller keeps. */
export interface IslandTimeline {
  /** Whether a timeline plays, so layers with motion are given to it. */
  readonly playing: boolean
  /** Takes a rendered layer's element and its motion, or lets it go when the element is gone. */
  register(path: string, element: Element | null, motion: LayerMotion): void
}

/**
 * The timeline an island's layers play on: each layer's motion as a Motion animation, held
 * paused and set every frame to `time`, the timeline position the canvas draws, so the island
 * and the canvas around it show the same moment. Without a time, layers rest as designed.
 */
export function useIslandTimeline(time: () => number | null): IslandTimeline {
  const playing = new Map<string, { element: Element; motion: LayerMotion; controls: Controls }>()
  const stop = (path: string) => {
    playing.get(path)?.controls.stop()
    playing.delete(path)
  }
  useRafFn(() => {
    const at = time()
    if (at === null) return
    for (const { controls } of playing.values()) controls.time = at
  })
  onScopeDispose(() => {
    for (const path of playing.keys()) stop(path)
  })
  return {
    get playing() {
      return time() !== null
    },
    register(path, element, motion) {
      const current = playing.get(path)
      if (current?.element === element && current.motion === motion) return
      stop(path)
      if (!element || time() === null) return
      const { keyframes, options } = animation(motion)
      const controls = animate(element, keyframes, options)
      controls.pause()
      controls.time = time() ?? 0
      playing.set(path, { element, motion, controls })
    }
  }
}
