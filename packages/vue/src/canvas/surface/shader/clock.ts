/**
 * How far a playing shader's animation has run. It advances by the time between the frames it
 * draws, so it keeps its speed however often it draws, and stands still while it is out of view.
 */
export interface ShaderClock {
  /** Seconds the animation has run. */
  elapsed: number
  /** When it last drew; null before its renderer has drawn a frame. */
  drawnAt: number | null
  /** Whether it went out of view since it last drew. */
  held: boolean
}

/** A clock at `elapsed` seconds, for a renderer yet to draw, as one taking over from another. */
export function createShaderClock(elapsed = 0): ShaderClock {
  return { elapsed, drawnAt: null, held: false }
}

/** Stops the clock until the next frame it draws, which goes on from where it stood. */
export function holdShaderClock(clock: ShaderClock): void {
  clock.held = true
}

/**
 * Moves the clock to a frame drawn at `now` and returns the seconds its renderer advances. A
 * renderer's first frame jumps to `elapsed`, where the player it replaces had got to; a frame
 * after a hold advances nothing, so the hidden time is skipped rather than played through.
 */
export function advanceShaderClock(clock: ShaderClock, now: number): number {
  const { drawnAt, held } = clock
  clock.drawnAt = now
  clock.held = false
  if (drawnAt === null) {
    return clock.elapsed
  }
  const delta = held ? 0 : (now - drawnAt) / 1000
  clock.elapsed += delta
  return delta
}
