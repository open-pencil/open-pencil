/** Steps an axis may count in, times a power of ten: 1, 2, 5, 10, 20, 50, and so on. */
const NICE_STEPS = [1, 2, 5, 10] as const
/** About how many intervals a count axis is split into. */
const AXIS_INTERVALS = 4

/**
 * Whole-number ticks from zero past `max`, a round step apart, so every label is the value it
 * stands at: 0, 1K, 2K, 3K rather than 0, 650, 1.3K, a "2K" that is 1,950.
 */
export function countTicks(max: number): number[] {
  if (!(max > 0)) return [0, 1]
  const raw = max / AXIS_INTERVALS
  const magnitude = 10 ** Math.floor(Math.log10(raw))
  const step = Math.max(
    1,
    (NICE_STEPS.find((candidate) => candidate * magnitude >= raw) ?? 10) * magnitude
  )
  const intervals = Math.ceil(max / step)
  return Array.from({ length: intervals + 1 }, (_, index) => index * step)
}
