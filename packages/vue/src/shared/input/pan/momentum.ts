import { inertia } from 'motion-dom'

/** How far back release velocity looks, as MapLibre's pan inertia does. */
const VELOCITY_WINDOW_MS = 160
/** A finger held still this long before lifting releases without a fling. */
const RELEASE_HOLD_MS = 50
/** The fastest fling, in CSS pixels per second, as MapLibre caps its pan inertia. */
const MAX_FLING_SPEED = 1400
/** Below this release speed, in CSS pixels per second, there is no fling. */
const MIN_FLING_SPEED = 20
/** How fast a fling slows: iOS scroll views keep 0.998 of their speed per millisecond. */
const FLING_TIME_CONSTANT_MS = 500

/** After a pinch, the finger left down glides only once it has panned this long on its own… */
const PAN_AFTER_PINCH_MS = 200
/** …or this far, in CSS pixels: a finger still sliding as the pinch lifts is not a pan. */
const PAN_AFTER_PINCH_DISTANCE = 30

export type PanSample = { x: number; y: number; time: number }
/** CSS pixels per second. */
export type Velocity = { vx: number; vy: number }

type FrameScheduler = {
  request: (callback: (time: number) => void) => number
  cancel: (id: number) => void
}

const animationFrames: FrameScheduler = {
  request: (callback) => requestAnimationFrame(callback),
  cancel: (id) => cancelAnimationFrame(id)
}

/** The finger's velocity when it lifted at `now`, from the samples of the last moments of the swipe. */
export function releaseVelocity(samples: readonly PanSample[], now: number): Velocity | null {
  const last = samples.at(-1)
  if (!last || now - last.time > RELEASE_HOLD_MS) return null
  const first = samples.find((sample) => last.time - sample.time <= VELOCITY_WINDOW_MS)
  if (!first || first === last) return null
  const elapsed = (last.time - first.time) / 1000
  if (elapsed <= 0) return null
  return { vx: (last.x - first.x) / elapsed, vy: (last.y - first.y) / elapsed }
}

/**
 * Whether the finger left down after a pinch, lifting at `lift`, made a pan of its own since the
 * other finger lifted at `pinchEnd`, and so may fling; the slide of a pinch's last finger does not.
 */
export function pannedAfterPinch(pinchEnd: PanSample, lift: PanSample): boolean {
  return (
    lift.time - pinchEnd.time >= PAN_AFTER_PINCH_MS ||
    Math.hypot(lift.x - pinchEnd.x, lift.y - pinchEnd.y) >= PAN_AFTER_PINCH_DISTANCE
  )
}

/**
 * Keeps a touch pan moving after the finger lifts, on Motion's inertia: the glide starts at the
 * finger's speed and slows as an iOS scroll view does. Each frame samples the curve at its own
 * timestamp; Motion's animation player rounds its clock to whole milliseconds, which made 16 and
 * 17 ms steps of 60 Hz frames. `track` records the finger, `release` starts the fling and says
 * whether there is one, and `stop` ends it, as a new touch must. `onEnd` runs once a fling has
 * come to rest or been stopped.
 */
export function createPanMomentum(
  pan: (dx: number, dy: number) => void,
  { frames = animationFrames, onEnd }: { frames?: FrameScheduler; onEnd?: () => void } = {}
) {
  let samples: PanSample[] = []
  let frameId = 0

  function stop() {
    if (!frameId) return
    frames.cancel(frameId)
    frameId = 0
    onEnd?.()
  }

  function track(x: number, y: number, time: number) {
    samples.push({ x, y, time })
    samples = samples.filter((sample) => time - sample.time <= VELOCITY_WINDOW_MS)
  }

  function reset() {
    samples = []
  }

  function release(time: number): boolean {
    stop()
    const velocity = releaseVelocity(samples, time)
    samples = []
    if (!velocity) return false
    const speed = Math.hypot(velocity.vx, velocity.vy)
    if (speed < MIN_FLING_SPEED) return false
    // One distance along the release direction, so both axes come to rest together.
    const directionX = velocity.vx / speed
    const directionY = velocity.vy / speed
    const glide = inertia({
      keyframes: [0],
      velocity: Math.min(speed, MAX_FLING_SPEED),
      // Motion travels `power` × velocity; the time constant in seconds starts the glide at the
      // finger's own speed instead of a jump ahead of it.
      power: FLING_TIME_CONSTANT_MS / 1000,
      timeConstant: FLING_TIME_CONSTANT_MS,
      restDelta: 0.5
    })
    let travelled = 0

    const step = (now: number) => {
      const { value, done } = glide.next(Math.max(now - time, 0))
      const distance = value - travelled
      travelled = value
      pan(directionX * distance, directionY * distance)
      if (!done) {
        frameId = frames.request(step)
        return
      }
      frameId = 0
      onEnd?.()
    }
    frameId = frames.request(step)
    return true
  }

  return { track, reset, release, stop }
}
