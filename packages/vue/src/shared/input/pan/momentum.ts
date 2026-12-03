/** How far back release velocity looks; older samples describe an earlier part of the swipe. */
const VELOCITY_WINDOW_MS = 100
/** A finger held still this long before lifting releases without a fling. */
const RELEASE_HOLD_MS = 50
/** Velocity kept per millisecond, UIScrollView's normal deceleration rate. */
const DECELERATION_PER_MS = 0.998
/** Below this speed, in CSS pixels per millisecond, a fling is no longer worth repainting. */
const MIN_FLING_SPEED = 0.02
/** A frame longer than this, such as after a backgrounded tab, counts as this long. */
const MAX_FRAME_MS = 64

type PanSample = { x: number; y: number; time: number }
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
  const elapsed = last.time - first.time
  if (elapsed <= 0) return null
  return { vx: (last.x - first.x) / elapsed, vy: (last.y - first.y) / elapsed }
}

/**
 * Keeps a touch pan moving after the finger lifts, slowing it the way iOS scroll views do.
 * `track` records the finger, `release` starts the fling, and `stop` ends it, as a new touch must.
 */
export function createPanMomentum(
  pan: (dx: number, dy: number) => void,
  frames: FrameScheduler = animationFrames
) {
  let samples: PanSample[] = []
  let frameId = 0

  function stop() {
    if (frameId) frames.cancel(frameId)
    frameId = 0
  }

  function track(x: number, y: number, time: number) {
    samples.push({ x, y, time })
    samples = samples.filter((sample) => time - sample.time <= VELOCITY_WINDOW_MS)
  }

  function reset() {
    samples = []
  }

  function release(time: number) {
    stop()
    const velocity = releaseVelocity(samples, time)
    samples = []
    if (!velocity || Math.hypot(velocity.vx, velocity.vy) < MIN_FLING_SPEED) return
    let { vx, vy } = velocity
    let previous = time

    const step = (now: number) => {
      const elapsed = Math.min(Math.max(now - previous, 0), MAX_FRAME_MS)
      previous = now
      const decay = DECELERATION_PER_MS ** elapsed
      // Distance travelled while velocity decays exponentially over `elapsed`.
      const travel = elapsed === 0 ? 0 : (1 - decay) / -Math.log(DECELERATION_PER_MS)
      pan(vx * travel, vy * travel)
      vx *= decay
      vy *= decay
      frameId = Math.hypot(vx, vy) < MIN_FLING_SPEED ? 0 : frames.request(step)
    }
    frameId = frames.request(step)
  }

  return { track, reset, release, stop }
}
