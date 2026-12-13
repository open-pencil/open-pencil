/** How finely an exporter samples a stretch its target cannot ease as the timeline does, steps a second. */
export const MOTION_SAMPLES_PER_SECOND = 30

/** How far a sample may stray from the line its kept neighbours draw, as a share of its range. */
export const MOTION_SAMPLE_TOLERANCE = 0.005

/** A sampled moment: when it is, and the numbers the motion holds then, in a fixed order. */
export interface MotionSample {
  time: number
  numbers: readonly number[]
}

/**
 * The samples of a run that the line between the samples kept either side does not already draw,
 * within the tolerance of each number's range, as Ramer–Douglas–Peucker keeps a curve's corners.
 * The first and last samples always stay; every sample must hold as many numbers as the first.
 */
export function simplifiedSamples<T extends MotionSample>(run: readonly T[]): T[] {
  if (run.length < 3) return [...run]
  const width = run[0].numbers.length
  const span = Array.from({ length: width }, (_, at) => {
    let low = Infinity
    let high = -Infinity
    for (const sample of run) {
      low = Math.min(low, sample.numbers[at])
      high = Math.max(high, sample.numbers[at])
    }
    return high - low
  })
  const keep = new Set([0, run.length - 1])
  const visit = (from: number, to: number) => {
    let farthest = -1
    let worst = 0
    for (let index = from + 1; index < to; index++) {
      const share = (run[index].time - run[from].time) / (run[to].time - run[from].time)
      for (let at = 0; at < width; at++) {
        const start = run[from].numbers[at]
        const line = start + (run[to].numbers[at] - start) * share
        const off = span[at] > 0 ? Math.abs(run[index].numbers[at] - line) / span[at] : 0
        if (off > worst) [worst, farthest] = [off, index]
      }
    }
    if (farthest < 0 || worst <= MOTION_SAMPLE_TOLERANCE) return
    keep.add(farthest)
    visit(from, farthest)
    visit(farthest, to)
  }
  visit(0, run.length - 1)
  return run.filter((_, index) => keep.has(index))
}
